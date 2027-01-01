# @pyreon/zero-content

## 0.64.0

### Patch Changes

- Updated dependencies [[`632f7a6`](https://github.com/pyreon/pyreon/commit/632f7a60788ddec8ece5e68f5a51f04aef3705d9), [`a14f918`](https://github.com/pyreon/pyreon/commit/a14f91818febd7974a692a267b5abef4b9ebeb15)]:
  - @pyreon/zero@0.64.0
  - @pyreon/core@0.64.0
  - @pyreon/head@0.64.0
  - @pyreon/router@0.64.0
  - @pyreon/runtime-dom@0.64.0
  - @pyreon/reactivity@0.64.0
  - @pyreon/validation@0.64.0

## 0.63.0

### Patch Changes

- [#5898](https://github.com/pyreon/pyreon/pull/5898) [`83bc499`](https://github.com/pyreon/pyreon/commit/83bc49904d2e745550f3e809ebc1e528747eae39) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The body of an RSS item (`seo.rss` with `content: 'full'`) has the same text as the page. It was read with other Markdown rules:

  - `10:30` and `test:e2e` lost what comes after the colon.
  - Two numbers with a tilde, as in `~86% … (~+28%)`, struck out the text between them.
  - `::: tip` with a space, `import` lines and `{/* comments */}` were shown as text.
  - The title of a callout in braces, `:::tip{title="…"}`, was lost.
  - The braces of a formula were lost. A formula and a diagram are a code block with their source now.
  - HTML tags were dropped, so the cells of a `<table>` or the items of a `<ul>` ran together. A tag stays, with attributes such as `href`, `src`, `alt` and `title`.
  - A link or an image has an address of the site, or one with `http(s)`, `mailto` or `tel`. Any other address is left out.

  On a page:

  - A link and an image by name work: `[text][id]` or `![alt][id]` with `[id]: /url` below. They left a note about an unhandled node in the text.
  - A block with a name that is not known, such as `:::success`, shows its title and what is inside it instead of such a note, and the build names it once.
  - `:::caution` and `:::important`, which other tools have, are callouts: they look like `:::warning` and `:::info`.

- Updated dependencies [[`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`c783bff`](https://github.com/pyreon/pyreon/commit/c783bff79c764687b7b5c34eeee57332619ed75c), [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`19d4445`](https://github.com/pyreon/pyreon/commit/19d444524f54a34e039d04abddda40a7f2283d9b), [`e095a6c`](https://github.com/pyreon/pyreon/commit/e095a6c3e420b57bc3696b3e7a9cfc912caafb25), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`ec87c46`](https://github.com/pyreon/pyreon/commit/ec87c46d22b0f5e96729f093e77b7942c430d80e), [`dd3c197`](https://github.com/pyreon/pyreon/commit/dd3c1974fc4cb162f91686d1ff67de21c0b84964), [`92554f0`](https://github.com/pyreon/pyreon/commit/92554f0a6d177660f4a2abd7367cd1c101458705), [`aef4ab8`](https://github.com/pyreon/pyreon/commit/aef4ab89de9ad6c10f6334d64dbf512a2ce2ea61), [`b816c7d`](https://github.com/pyreon/pyreon/commit/b816c7da4615fe768d59b569f6672b3761f9fb5b), [`55bdc58`](https://github.com/pyreon/pyreon/commit/55bdc58e5d9b70ef207794de37d3feec28b413d0), [`f890817`](https://github.com/pyreon/pyreon/commit/f890817423757eda1a23a5d19383bb1ed13597b7), [`bb909d5`](https://github.com/pyreon/pyreon/commit/bb909d5fd98e41dcfe2cfdf7b3333205b9d45b3a), [`edc3f11`](https://github.com/pyreon/pyreon/commit/edc3f11cb6ab9a933279361add3ede9085a726e7), [`7423533`](https://github.com/pyreon/pyreon/commit/7423533c7f921f24b0e5c462756516bf92766ba0), [`e0985d2`](https://github.com/pyreon/pyreon/commit/e0985d21673f3492154735b07f17b1e2567771b8), [`ac14fa8`](https://github.com/pyreon/pyreon/commit/ac14fa8cb79bba51e544d9cf15e7349065f9cc86)]:
  - @pyreon/router@0.63.0
  - @pyreon/zero@0.63.0
  - @pyreon/runtime-dom@0.63.0
  - @pyreon/core@0.63.0
  - @pyreon/validation@0.63.0
  - @pyreon/head@0.63.0
  - @pyreon/reactivity@0.63.0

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

- [#5781](https://github.com/pyreon/pyreon/pull/5781) [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - What a visitor typed, ticked or chose before the page was hydrated is kept, and your app gets it. Until now hydration put every field that has a `value` or `checked` from the app back to the app's value, so a form that was filled in while the JavaScript was loading lost it ([#5583](https://github.com/pyreon/pyreon/issues/5583)).

  The field keeps what the visitor did and gets its `input` and `change` events once the handlers are attached. This also works in islands and in `lazy` or async components, when they are hydrated, and every handler of your app hears of a change once. A field that nobody changed has the value of the app, as before, also when the browser filled it in again after Reload or Back.

  Not carried over: text in a `contenteditable` element, and a handler that only listens to `click`.

  Only an app that hydrates and has a form field carries the code, about 0.5 KB (gzip). The compiler asks for it with a call of the new `trackVisitorChanges()`, also for the fields of our packages: `Field`, `Select` and `Toggle` of `@pyreon/primitives`, the `Field` of a feature, and `<Playground>`. In React, Preact, Vue, Solid and Svelte mode the compat package makes the call, so an app in one of these modes carries the code whenever it hydrates.

  Upgrade: none for an app that is compiled or uses a compat package. Manual for one without the compiler, or whose only fields have a tag that is known when the app runs, like `<Dynamic component={kind} />`: call `trackVisitorChanges()` once before `hydrateRoot()`. In development a warning names such a field. A package that is built without the compiler calls it at the top of the module that holds the field.

- [#5766](https://github.com/pyreon/pyreon/pull/5766) [`ab78c14`](https://github.com/pyreon/pyreon/commit/ab78c14b4e6a755b7ed00e498a2d8a33138597dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The search of the dev server finds the pages again after Vite restarted, for example because `vite.config.ts` was edited: until now its index was empty until the server was started by hand. When an edit of a page is undone, the index has the earlier text again.
- Updated dependencies [[`120e5fb`](https://github.com/pyreon/pyreon/commit/120e5fb3b4b293177b2cd7a8b46d247308d4cd73), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`1ad98e5`](https://github.com/pyreon/pyreon/commit/1ad98e59b90ef84872e85a659bf70e5971e57a03), [`f78b208`](https://github.com/pyreon/pyreon/commit/f78b2085e9c5dd8e92a6a591135d6f7f11d0b97d), [`0816330`](https://github.com/pyreon/pyreon/commit/0816330e18bdfeb6663ecb5d73407ee2ddbd8ec7), [`0cb78e0`](https://github.com/pyreon/pyreon/commit/0cb78e011a942bbd1d987e938cd39e5c43b03e0e), [`c097b9a`](https://github.com/pyreon/pyreon/commit/c097b9a9ffb0b8d91f3c211db620b1fe9c57d60d), [`5156231`](https://github.com/pyreon/pyreon/commit/5156231678f3145b1ddd076722358c856f5814b2), [`53c0b8f`](https://github.com/pyreon/pyreon/commit/53c0b8f499f5448706b363ddf0ccbc36c57a9fc7), [`ff06036`](https://github.com/pyreon/pyreon/commit/ff06036008bd292c8912fa1f3647405f4c91a78b), [`aa3717a`](https://github.com/pyreon/pyreon/commit/aa3717a5052172de33b5a8545189295ba6130ecf), [`c4493f1`](https://github.com/pyreon/pyreon/commit/c4493f18aa219b4b42f90bcba89ed6479461c266), [`4c58f0f`](https://github.com/pyreon/pyreon/commit/4c58f0f32ec89a3bc9d4d1cb6bff965b3c51aa6a), [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74), [`bfd3dc4`](https://github.com/pyreon/pyreon/commit/bfd3dc4d79c60bdfa59666796b580d71821c212f), [`0e1ae10`](https://github.com/pyreon/pyreon/commit/0e1ae10c091924d2caee552de6d376c817a2421e), [`e33ee8e`](https://github.com/pyreon/pyreon/commit/e33ee8e64b4febaca5fd66fd93c886f8a59029e4), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`329b48e`](https://github.com/pyreon/pyreon/commit/329b48efb20b2adbf0bf04712d7d26f9dc1c7b74), [`5c96e09`](https://github.com/pyreon/pyreon/commit/5c96e0977f5e0592bd09b017d8ec397596c257f0), [`fecb11d`](https://github.com/pyreon/pyreon/commit/fecb11d16a96a8cd4e48abeea345b5c9bb13a68a), [`3dee1bb`](https://github.com/pyreon/pyreon/commit/3dee1bbbd3636e9324a3955449d30aef4fda6a0a), [`dc09b82`](https://github.com/pyreon/pyreon/commit/dc09b8203aecc8885d8ab7904221718d419450b4), [`062c5d1`](https://github.com/pyreon/pyreon/commit/062c5d1bc3b1691e2650ff8160a869a044b6c619), [`1ca9170`](https://github.com/pyreon/pyreon/commit/1ca91706bf3b3a4417b562013a9fced3e4f6279a), [`38bd69e`](https://github.com/pyreon/pyreon/commit/38bd69e720eb857974be511b6666a5bb07c17fca), [`4be985b`](https://github.com/pyreon/pyreon/commit/4be985b679af205e28821b1a44079c273d656e69), [`2f33091`](https://github.com/pyreon/pyreon/commit/2f330912d9258d6bf2ed4803e49116bebf50da46), [`71f749c`](https://github.com/pyreon/pyreon/commit/71f749c03772432731d9061405ba2b2bba4ee166), [`3ed0071`](https://github.com/pyreon/pyreon/commit/3ed0071ec5eecc3c367cc598218796a7b4426b11), [`5db83fa`](https://github.com/pyreon/pyreon/commit/5db83fa674487e186f99a22d02eefc91fea2ebd4), [`9d2bb98`](https://github.com/pyreon/pyreon/commit/9d2bb9882194f68a88ca78e7389943c52b01f638), [`74d6337`](https://github.com/pyreon/pyreon/commit/74d633752f453ca84b84a9c0b99f0145f82a1097), [`d0e366b`](https://github.com/pyreon/pyreon/commit/d0e366bc66244f37bb9180dcd87028584a96c103), [`882b47f`](https://github.com/pyreon/pyreon/commit/882b47f11568573473745bb2c1abcbe74dd8ba3b)]:
  - @pyreon/router@0.62.0
  - @pyreon/validation@0.62.0
  - @pyreon/zero@0.62.0
  - @pyreon/runtime-dom@0.62.0
  - @pyreon/reactivity@0.62.0
  - @pyreon/core@0.62.0
  - @pyreon/head@0.62.0

## 0.61.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.61.1
  - @pyreon/head@0.61.1
  - @pyreon/reactivity@0.61.1
  - @pyreon/router@0.61.1
  - @pyreon/validation@0.61.1

## 0.61.0

### Minor Changes

- [#5631](https://github.com/pyreon/pyreon/pull/5631) [`acfb68e`](https://github.com/pyreon/pyreon/commit/acfb68e450a0b40eb4788c6c6bc311d953fdc0a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Repairs to the types an app gets for its content, once its `tsconfig.json` includes `.pyreon/**/*`:

  - The types that `dev` and `build` write into `.pyreon/` declare `virtual:zero-content/collections` and `virtual:zero-content/components`. Only the blog starter declared them before, so with TypeScript 6 any other app got TS2882 for `import 'virtual:zero-content/collections'`.
  - `defineConfig` keeps the types of its collections. The `data` of an entry from `getCollection`, `getEntry` or `getEntries` has the type of the collection's schema; it was `unknown`. A cast that contradicts the schema is a type error now. A config that you annotate as `ContentConfig` yourself keeps `unknown`: remove the annotation.
  - The blog starter includes `.pyreon/**/*`. In an existing blog, add it to `include` in `tsconfig.json`.
  - `dev` and `build` no longer write `.pyreon/tsconfig.json`. A project that extended it did not get the content types: TypeScript replaces an inherited `include` and does not add to it.

  Upgrade: manual — if your `tsconfig.json` extends `./.pyreon/tsconfig.json`, remove the `extends` entry and add `.pyreon/**/*` to `include`. A cast of an entry's `data` that contradicts the collection's schema is a type error now.

### Patch Changes

- [#5632](https://github.com/pyreon/pyreon/pull/5632) [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The messages about a package that is not installed (KaTeX, Mermaid, sharp, the document formats, Vim keys, Playwright, Vite for `atlas` and `loom`) fit npm, pnpm and yarn too. They no longer read as if only Bun could install the package, and a dev dependency is written with `-D`: `-d` means that in Bun only. The repository's own documentation check (`doc-claims`) rejects such a message from now on.

- [#5694](https://github.com/pyreon/pyreon/pull/5694) [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An app goes on when the browser refuses to write its history (Safari allows 100 writes in 10 seconds), now in these places too:

  - A router in hash mode shows the page of the entry that Back or Forward goes to, also when that entry has the address that is already on screen.
  - When a guard refuses a step Back or Forward, the browser returns to the entry of the page on screen, also after two or three quick steps; it stopped one or more entries off. The entry gets the address of that page, if the browser had refused to write it before. What the app itself has added to the address (`?tab=2`) stays.
  - `useOidc()` completes the sign-in and removes the code from the address as soon as the browser allows it.
  - A click in the table of contents scrolls to the heading, and the pages of Loom and Atlas keep working. The address follows with the next accepted write.

  Upgrade: none

- [#5615](https://github.com/pyreon/pyreon/pull/5615) [`d77aec0`](https://github.com/pyreon/pyreon/commit/d77aec0cd73a22b414e7ed58509e3ce9e221dfc7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A table in Markdown stands in a `<div class="table-scroll">`. Give that box `overflow-x: auto`, and a wide table scrolls in it instead of widening the page, while the `<table>` keeps its columns and its role for screen readers. The blog template has the rule.

  Upgrade: manual — if your stylesheet gives `table` itself `display: block` and `overflow-x: auto`, move the two to that box.

- Updated dependencies [[`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`2406527`](https://github.com/pyreon/pyreon/commit/24065277b6322ad2885a4a0b830a8bc0cab23215), [`457bc77`](https://github.com/pyreon/pyreon/commit/457bc777a924f45a0151bb758297187f0bbdfc4c), [`cfc1c1d`](https://github.com/pyreon/pyreon/commit/cfc1c1d8896caa55872d00b2aaa2ea8b87456139), [`942fb3e`](https://github.com/pyreon/pyreon/commit/942fb3e3ce1cbc9b1c45866c00f8e4df2c0d2a37), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`a24c93a`](https://github.com/pyreon/pyreon/commit/a24c93a76cd079ee7b616813d8f6d35e747a583a), [`aa82c2c`](https://github.com/pyreon/pyreon/commit/aa82c2cececbb28a598e8cbaf513ad9751c3f0c5), [`c362fe6`](https://github.com/pyreon/pyreon/commit/c362fe66f231eb99df5f86a403e313c1781a7486), [`fd8650f`](https://github.com/pyreon/pyreon/commit/fd8650f36e8d20c47d9656149524dc677e93189e), [`4379121`](https://github.com/pyreon/pyreon/commit/437912157debdc191edbbd14a90875f7ee07e2cd), [`e0287d3`](https://github.com/pyreon/pyreon/commit/e0287d3af44dbaa356f666fb6778f58fc2774afd), [`97cadf3`](https://github.com/pyreon/pyreon/commit/97cadf333894d226d5cb6a5735300d0761f5dc05), [`30f5088`](https://github.com/pyreon/pyreon/commit/30f50880a846a114b66b4b806afec1724780e438), [`87cb198`](https://github.com/pyreon/pyreon/commit/87cb198d6e4b1b9928aebfaa7f226109e732573d), [`ec58eb0`](https://github.com/pyreon/pyreon/commit/ec58eb07e377f8dbbb9b30665837e04d900ec786), [`546c830`](https://github.com/pyreon/pyreon/commit/546c83026f27de4d95f205b2dc6e7d026134fb17), [`e2f7f8f`](https://github.com/pyreon/pyreon/commit/e2f7f8f940ae0f6692cabee054b4a4ecf9c477cb), [`1368482`](https://github.com/pyreon/pyreon/commit/13684823928a59ac1bba09e6bca6ae8e4659bfe5), [`ea0501f`](https://github.com/pyreon/pyreon/commit/ea0501f0860f21abd55a3d61b5e7958a7a853bc7), [`b0dc728`](https://github.com/pyreon/pyreon/commit/b0dc728663d6f053527adef6cb18734bcd5418a6), [`f181f69`](https://github.com/pyreon/pyreon/commit/f181f69833f7f1e81e89208c2384364e7bdc4fa4), [`45cd6e5`](https://github.com/pyreon/pyreon/commit/45cd6e50a4fb430c37e4428260a70d52dda577a3), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4), [`ddeadab`](https://github.com/pyreon/pyreon/commit/ddeadab3a764129d4224a6bb33558a0e05373ab0), [`937c8d5`](https://github.com/pyreon/pyreon/commit/937c8d5be6374dc6971934112ccd27ba92d18c52), [`12c89ba`](https://github.com/pyreon/pyreon/commit/12c89ba4f00e1d0a857ae2e97a4b049bcc650ab4), [`4b84b79`](https://github.com/pyreon/pyreon/commit/4b84b7988bfe4ca365d9e00fd95961516f2b8f0f), [`21fbdbd`](https://github.com/pyreon/pyreon/commit/21fbdbde11f35f2156534afc7d5b72e372b77a02), [`26132a3`](https://github.com/pyreon/pyreon/commit/26132a3261aca8600cbdf20622c7ebbf7c1e6ed1), [`410133b`](https://github.com/pyreon/pyreon/commit/410133b0be6a7257647f6cbe2f6894fa7cc2d080), [`f9100c9`](https://github.com/pyreon/pyreon/commit/f9100c98def356384b06a1baa6f83fe74a2e739e), [`93539f0`](https://github.com/pyreon/pyreon/commit/93539f0a7c42b7a66a06e66971362bc96f5abd0d), [`c4ec0b7`](https://github.com/pyreon/pyreon/commit/c4ec0b75364ff07a442d72bc8c3b07e2d145f99c), [`e10d974`](https://github.com/pyreon/pyreon/commit/e10d9741ee29e808444f4cba6e4d3e436d99dfd9)]:
  - @pyreon/runtime-dom@0.61.0
  - @pyreon/core@0.61.0
  - @pyreon/reactivity@0.61.0
  - @pyreon/zero@0.61.0
  - @pyreon/router@0.61.0
  - @pyreon/head@0.61.0
  - @pyreon/validation@0.61.0

## 0.60.1

### Patch Changes

- [#5613](https://github.com/pyreon/pyreon/pull/5613) [`d0a3a74`](https://github.com/pyreon/pyreon/commit/d0a3a74491aefd60d676e55e9683c81fc280cbfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lists in Markdown have the markup of CommonMark. In a list without blank lines the text of an item stands directly in its `<li>`; only a list with blank lines has a `<p>` in its items. If your stylesheet sets the space between items through `li > p`, set it on `li` too.

  A checklist (`- [x]`) has GitHub's class names, `contains-task-list` on the list and `task-list-item` on the item, and the text of an item is the `<label>` of its checkbox. The blog template shows the box where the bullet would be.

  A callout or `:::details` inside another one keeps its text, and so do formatted words in a `[label]`. The excerpt of a page is its first paragraph outside a callout; a page with no other paragraph takes the first one in a callout.

- [#5609](https://github.com/pyreon/pyreon/pull/5609) [`e9977cf`](https://github.com/pyreon/pyreon/commit/e9977cf2dc267b5a93ab40680f4582b0a4c0eb02) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The READMEs and the reference that the MCP server answers from say what a route's `revalidate` does, what `zero preview` runs for each kind of build, which seven deploy adapters there are, and which `include` TypeScript needs for the generated content types.
- Updated dependencies []:
  - @pyreon/core@0.60.1
  - @pyreon/head@0.60.1
  - @pyreon/router@0.60.1
  - @pyreon/validation@0.60.1

## 0.60.0

### Minor Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - CSS variables are `--pyreon-<package>-…`, and one set colours every package

  `--pcal-…` is `--pyreon-calendar-…`, `--pcmd-…` is `--pyreon-command-…`, `--stagger-index`, `--stagger-interval`, `--kinetic-delay` and `--kinetic-leave-delay` are `--pyreon-kinetic-index`, `-interval`, `-delay` and `-leave-delay`. The codemod `one-name-per-concept` renames them in style sheets, strings and style objects of a project that uses the package. Class names are the same.

  Each variable falls back to one that the packages share: `--pyreon-bg`, `--pyreon-fg`, `--pyreon-muted`, `--pyreon-border`, `--pyreon-accent`, `--pyreon-accent-fg`, `--pyreon-radius` and `--pyreon-font`. Set them once on `:root` and the calendar, the command palette, flows, toasts and the blog follow. Toasts have variables of their own now (`--pyreon-toast-bg`, …).

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One name per concept in Zero: the colour mode, rate limits, image paths

  - The colour mode is called that everywhere: `colorMode`, `setColorMode`, `toggleColorMode`, `resolvedColorMode`, `initColorMode`, `ColorModeToggle`, `colorModeScript` and `setSSRColorModeDefault`, from `@pyreon/zero/color-mode` (it was `@pyreon/zero/theme`), and `zero({ colorMode: true })`. The stored key and the `data-theme` attribute are the same, so a visitor keeps the choice and your CSS keeps working.
  - `rateLimitMiddleware({ windowMs, key })`: the window is in **milliseconds** (it was `window`, in seconds), and `keyFn` is `key`. The middleware throws when it is created with one of the former names, or with a `max` or `windowMs` that is not a number in range, and warns in development about a `windowMs` below 1000.
  - `ogImagePath(name, { locale, outDir, format })` and `loadSearchIndex(url, { fetch })` take one options object, and `fetchFn` of `useSearch` is `fetch`.

  The codemod multiplies a number that is written in `window`. A window from a variable, and every place that reads or sets one, stays as it is and is listed with the factor.

  Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

  Upgrade: codemod one-name-per-concept

- [#5590](https://github.com/pyreon/pyreon/pull/5590) [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Search loads its index again after a failed load. One failed request used to leave `useSearch()` and `<Search>` on `'searching'` until the page was reloaded.

  - `status` has a new value, `'error'`: the index could not be loaded for the current query. The next search, or the next opening, loads it again. The cause is logged to the console and is no longer an unhandled rejection.
  - `<Search>` shows a message for it, in the place of the "no results" message. Set the text with the new `errorText` prop, a function of the query like `noResultsText`.
  - Clearing the field empties the results at once, also while the index is still loading, and a search that finishes after its component is gone writes nothing.
  - Two search components with different `catalogUrl` or `fetchFn` options each keep their own index. Components with the same options share one request.

  If your own UI has a `switch` over every value of `status`, add a case for `'error'`.

  The build's code highlighter follows the same rule: when it fails to start, the next page starts it again, a theme changed while it starts is the one that is used, and pages that are being built with the older theme still finish.

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Hooks work in every component of a compat app, not only in JSX. A page, `_layout`, `_error`, `_loading` or `_404` with `useState` at its top failed with "Hook called outside of a component render" in a `--compat react` or `--compat preact` project. So did a component passed to `styled()`, `rocketstyle`, `Dynamic`, `Defer`, `lazy()` of `@pyreon/core`, `island()`, a slot of `@pyreon/elements`, a table cell or a `@pyreon/flow` node.

  A component without a hook, such as `({ value }) => <b>{value}</b>`, shows a changed prop in these places too; it kept the first value. One that sets something up in its body (an effect, `useForm`, `useQuery`) still runs once. If a component makes a bare `signal()` and also reads a changing prop in its body, the change makes the signal anew: read the prop in a function, `{() => props.query.tab}`, or keep the state in `useState`. Development warns about it. A component whose only hook is `useContext`, `useDeferredValue` or `useTransition` follows later changes now. In Preact mode, `defaultProps` of a function component are filled in here as well.

  Storybook's default render shows such a component inside its layer as well.

  In development, two compat layers on one page and a layer that loads after the app has started are reported in the console.

- [#5590](https://github.com/pyreon/pyreon/pull/5590) [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - When the file of an `<Example>` does not load, the page names the cause (`failed to load: …`). It used to say that the file had no default export.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `:::mermaid` and `:::math` blocks in Markdown pass on the text as you wrote it. A diagram with more than one line reached Mermaid with `\n` as two characters and was not drawn, a LaTeX command such as `\frac{a}{b}` reached KaTeX with two backslashes, and a page with a quote in such a block, for example `A["Label"]`, did not compile. The same holds for the label of a `:::details` block and for attributes of components in MDX that contain a quote, a backslash or an entity such as `&lt;`. Pages without these compile to the same code as before.

  A paragraph that starts in lower case stays below the block that ends before it. The closing `:::` and that paragraph were read as the start of a new block, so "where a is x." below a formula was gone, and after a `:::tip` the rest of the page stood inside the callout. A formula or a diagram is also cut out of the page at the right place when a fence has a space (`::: math`), when a block earlier on the page has one, and when the fence has more than three colons.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - One navigation link. `Link` and `useLink` live in `@pyreon/router`, and `@pyreon/zero` re-exports them. The router's `RouterLink` is now `Link`, and zero's own `<Link href>` is gone: the prop is `to` everywhere.

  - `prefetch` is `'intent'` (default: hover, focus, touch start), `'viewport'` or `'none'`. `'hover'` is gone.
  - A link is active by whole path segments: `/users` is active on `/users/1`, not on `/users-admin`.
  - `classifyHref` has a new kind, `'unsafe'`, for an address that may not be a link: `<Link>` renders an `<a>` without an `href` for it and never navigates, whatever `external` says. An address on another host is external.
  - `useLink(props)` returns everything `<Link>` puts on its `<a>`, for your own link component. It replaces zero's `createLink` and `LinkRenderProps`.
  - Removed from zero: `createLink`, `LinkRenderProps`, `prefetchRoute`. Use `useLink` and `router.preloadComponents(path)`.
  - The native compiler lowers the router's `<Link>`; the `<RouterLink>` tag is gone there too.

  Upgrade: codemod link-unify

  The by-hand steps (`createLink`, `prefetchRoute`) are in the upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-link

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - In a React or Preact compat app, a Pyreon component stays as it is when its parent renders again, with its state and its elements, and shows the props of now. A prop that it reads in a function, an effect or JSX changes in place. A prop that it reads only while it sets up mounts it again, but only when the value is really another one: a new inline handler, and an object or array with equal content, are no change. A function that it calls while it sets up, like the `trigger` of an `Overlay`, or an inline function in an object, is another one with each render. So the component starts over then, as before, and shows the state of now.

  `Children` of React and `toChildArray` of Preact see each child on its own also in a component that a Pyreon component shows, and so do `List` with `wrapComponent` and the `Tabs` of `@pyreon/zero-content`.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The install command in the README brings everything that its first example imports. The description of `@pyreon/connector-document` names the packages it connects.

- [#5579](https://github.com/pyreon/pyreon/pull/5579) [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The README example of blog views is complete.

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Pages that import `@pyreon/zero-content` open on the dev server of an app installed from npm that has neither `mermaid` nor `katex`. They stayed empty with "Failed to resolve import "katex"", also when no formula or diagram was on the page: a new project from the blog template showed no post text in development. Both libraries are optional peer dependencies now. Install `katex` for formulas and `mermaid` for diagrams. `<Math>` and `<Mermaid>` still show their source without them, and in development the console says what to install, or why Mermaid could not draw a diagram. Built apps were not affected.

- [#5590](https://github.com/pyreon/pyreon/pull/5590) [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Drop the `esbuild` dependency: page modules get their JSX compiled by the Oxc transform Vite 8 already ships (`transformWithOxc`). The compiled modules are the same; a page-by-page comparison with esbuild over the 312 docs pages found no difference. The app's own `tsconfig` does not affect the output.
- Updated dependencies [[`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`41b6ff7`](https://github.com/pyreon/pyreon/commit/41b6ff704841b779618c252de3fbba9171a65557), [`e067bec`](https://github.com/pyreon/pyreon/commit/e067becef8634e747f813a0d419f5f23af414443), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`cdbbdf9`](https://github.com/pyreon/pyreon/commit/cdbbdf9bb91b96213dffcd32a441c435e7af3308), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`3515d81`](https://github.com/pyreon/pyreon/commit/3515d81c14372a8c2896e250d7b933066423eb20), [`1aa05f2`](https://github.com/pyreon/pyreon/commit/1aa05f25878d9cf5844348e9968decbce31b3288), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311), [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311)]:
  - @pyreon/core@0.60.0
  - @pyreon/zero@0.60.0
  - @pyreon/reactivity@0.60.0
  - @pyreon/runtime-dom@0.60.0
  - @pyreon/router@0.60.0
  - @pyreon/head@0.60.0
  - @pyreon/validation@0.60.0

## 0.59.1

### Patch Changes

- [#5331](https://github.com/pyreon/pyreon/pull/5331) [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Standard Schema v1 interfaces (`StandardSchemaV1`, and now also `StandardTypedV1`) are defined in `@pyreon/validation` instead of coming from the third-party `@standard-schema/spec` package. They are types only and structurally identical to the spec, so every schema library that implements Standard Schema (zod, valibot, arktype, Effect Schema, `@pyreon/validate`'s `s`) type-checks against them exactly as before; a type test locks them against the upstream package. `@pyreon/http`, `@pyreon/zero` and `@pyreon/zero-content` import the types from `@pyreon/validation` and no longer depend on `@standard-schema/spec`. `@pyreon/http` now lists `@pyreon/validation` as a regular dependency instead of an optional peer, because its published declarations name the type; its core still imports nothing from it at runtime.
- Updated dependencies [[`b66aad3`](https://github.com/pyreon/pyreon/commit/b66aad3cadccd89ada4f2bee2fb810742a258f3b), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`e31cbeb`](https://github.com/pyreon/pyreon/commit/e31cbebab3122f1a2458f9db6baa7842448f996d), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219), [`1a13d81`](https://github.com/pyreon/pyreon/commit/1a13d81280aee0976850825ba768038e65c0228e), [`8837565`](https://github.com/pyreon/pyreon/commit/8837565f55884c3a3ca7f2f4fbe24d88999a0da9), [`8e1d9c9`](https://github.com/pyreon/pyreon/commit/8e1d9c9ce55b4c6ca3ecefbc6364aa71c037b219)]:
  - @pyreon/head@0.59.1
  - @pyreon/router@0.59.1
  - @pyreon/validation@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [[`cbd5240`](https://github.com/pyreon/pyreon/commit/cbd524097c36ef16a90f3169b0cb14301f0b6245), [`c0505f1`](https://github.com/pyreon/pyreon/commit/c0505f131864f85c30a49e9cb93c5f18a91fd0c6), [`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`06d5646`](https://github.com/pyreon/pyreon/commit/06d564695d864c1a8f345c87f04f2eeef313313b), [`1f2f768`](https://github.com/pyreon/pyreon/commit/1f2f768c5f99faaa7a4a9af4be169da23d262337), [`fbedca6`](https://github.com/pyreon/pyreon/commit/fbedca651b985065c8b83630e045728d547f66d2), [`9eac264`](https://github.com/pyreon/pyreon/commit/9eac264d0a7d99e59089807631397b978725f878), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`f654f9e`](https://github.com/pyreon/pyreon/commit/f654f9e08c988bd2bd09a5e18f360f6fa902108d), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/runtime-dom@0.59.0
  - @pyreon/core@0.59.0
  - @pyreon/zero@0.59.0
  - @pyreon/router@0.59.0
  - @pyreon/reactivity@0.59.0
  - @pyreon/head@0.59.0

## 0.58.0

### Patch Changes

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

- [#5188](https://github.com/pyreon/pyreon/pull/5188) [`62f64e4`](https://github.com/pyreon/pyreon/commit/62f64e450fa0e9814085491489228a52b118cc2d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A soft line break next to a link, emphasis, inline code, an image or an inline component renders as one space, as CommonMark gives it (`it.⏎[Read more]` was `it.Read more`, `**bold**⏎word` was `boldword`). A line ending inside inline code is a space too, heading text in the `headings` export has its soft breaks as spaces, and a hard break separates words in `excerpt`. Hard breaks, code blocks and block boundaries are unchanged.
- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`62f64e4`](https://github.com/pyreon/pyreon/commit/62f64e450fa0e9814085491489228a52b118cc2d), [`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`90c6e5d`](https://github.com/pyreon/pyreon/commit/90c6e5d23345d82c9b8283517b04a4290c9c18f3), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`ac03b8a`](https://github.com/pyreon/pyreon/commit/ac03b8ad555e22c2553ef1c5fe5ad54684baaea9), [`020c6ec`](https://github.com/pyreon/pyreon/commit/020c6ec968f51b2bfe6dd6212a4fa63757e47b33), [`de29f93`](https://github.com/pyreon/pyreon/commit/de29f93a0859a462ebb385483fd927a6398ad99b), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f), [`87c93c5`](https://github.com/pyreon/pyreon/commit/87c93c549dcababd523b1366f39f740b65780e1a), [`1a0e7ce`](https://github.com/pyreon/pyreon/commit/1a0e7ceff545d091d6610e93b6811a4befaf4a2c)]:
  - @pyreon/head@0.58.0
  - @pyreon/core@0.58.0
  - @pyreon/zero@0.58.0
  - @pyreon/router@0.58.0
  - @pyreon/reactivity@0.58.0
  - @pyreon/runtime-dom@0.58.0

## 0.57.0

### Patch Changes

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

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`7056e0f`](https://github.com/pyreon/pyreon/commit/7056e0f9d07044a0a535fc2af287804304d212b7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca), [`c7ea403`](https://github.com/pyreon/pyreon/commit/c7ea40309d09ffd1742217eb98597c552a334518), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`adad019`](https://github.com/pyreon/pyreon/commit/adad0190478bb608e8a78a05352ffb964e77f4b5), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7)]:
  - @pyreon/runtime-dom@0.57.0
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0
  - @pyreon/router@0.57.0
  - @pyreon/zero@0.57.0
  - @pyreon/head@0.57.0

## 0.56.0

### Minor Changes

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

- [#4933](https://github.com/pyreon/pyreon/pull/4933) [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `vite` is now a peer dependency of `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` (`^8.3.8`), no longer a regular dependency. Before, an app whose own `vite` resolved differently from Zero's got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter` ([#4926](https://github.com/pyreon/pyreon/issues/4926)).

  **Breaking for apps that did not declare `vite` themselves** and relied on Zero installing it: add it to the app's `devDependencies` (`bun add -D vite`). Apps made with `create-zero` already declare it there. `devDependencies` is enough: nothing `@pyreon/zero` or `@pyreon/zero-content` loads at runtime imports Vite (the public-env loader in `@pyreon/zero/server` now imports it lazily, inside the build-time `config` hook), so a deployed server installed with `--production`, as the scaffolded Dockerfiles do, starts without it.

  Upgrade: manual — add `vite` `^8.3.8` to the app's devDependencies if the app does not declare it yet.

  When the client build ran on a different Vite copy than the one `@pyreon/zero` resolves, the SSR/SSG sub-build now forwards your plugins with fresh copies of their object-form hooks (`transform: { filter, handler }`), so it no longer crashes with two Vite copies installed. With one Vite (the normal case) your plugins are forwarded as the same objects, as before.

  New `create-zero` and `create-multiplatform` apps install `vite` `^8.3.8` (was `^8.3.7`, which admitted a Vite below Zero's floor).

### Patch Changes

- [#5032](https://github.com/pyreon/pyreon/pull/5032) [`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency floors raised to the current patch/minor releases so fresh installs pick up upstream fixes: `@codemirror/commands` ^6.11.2, `@codemirror/merge` ^6.13.0, `@codemirror/search` ^6.7.3, `@codemirror/view` ^6.44.2 (code); `@tanstack/query-*` ^5.108.6 (query, http); `@tanstack/store` ^0.11.3 (table); `@tanstack/virtual-core` ^3.19.17 (virtual); `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit` ^3.35.2 (rich-text); `@capsizecss/metrics` ^4.5.0 (zero); `hast-util-to-html` ^9.0.7 and `shiki` ^4.6.1 (zero-content). `create-zero` scaffolds `@tanstack/query-core` ^5.108.6 and `@tanstack/virtual-core` ^3.19.17 to match. No API changes.
- Updated dependencies [[`63a1358`](https://github.com/pyreon/pyreon/commit/63a1358c5c11adb3664185b60eee26f176fcf821), [`3f752c4`](https://github.com/pyreon/pyreon/commit/3f752c49f23555c01d6706046bbd5d4b5ab2ec88), [`7ee1a73`](https://github.com/pyreon/pyreon/commit/7ee1a73f6c4c8b44c8f46fa199537bba0c73e242), [`0763c38`](https://github.com/pyreon/pyreon/commit/0763c388e6ac6f4b6771203b6fa351b74c199da4), [`3576a94`](https://github.com/pyreon/pyreon/commit/3576a949abe6c449822e7be30883ac52b2aca898), [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7), [`3c97260`](https://github.com/pyreon/pyreon/commit/3c97260287d95c3a372eefcbc8defd8c8c2ca4e8), [`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`680f22a`](https://github.com/pyreon/pyreon/commit/680f22a0a7a8e1e3e5f84e7616cf60183057cf7a), [`bf3d9f9`](https://github.com/pyreon/pyreon/commit/bf3d9f92225deb3d9fdc389d56eb1e68c6d23d27), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55), [`a07bbf3`](https://github.com/pyreon/pyreon/commit/a07bbf3c8de3d6a34413582274e905dfa6e87edf), [`165cb54`](https://github.com/pyreon/pyreon/commit/165cb54163f390babcadbd89d221f77f1003827f), [`1be98a5`](https://github.com/pyreon/pyreon/commit/1be98a5296a3d4438eab847d6d9d074b973a7eac)]:
  - @pyreon/zero@0.56.0
  - @pyreon/runtime-dom@0.56.0
  - @pyreon/head@0.56.0
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0
  - @pyreon/router@0.56.0

## 0.55.0

### Minor Changes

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

### Patch Changes

- [#4857](https://github.com/pyreon/pyreon/pull/4857) [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Breaking (router): View Transitions are now opt-in.** A navigation no longer runs inside `document.startViewTransition()` unless you ask for it: `createRouter({ routes, viewTransition: true })` for the whole router, or `meta: { viewTransition: true }` on a route (meta merges down the matched chain, so a layout route covers its children). `meta.viewTransition: false` still opts one route out of a router that has them on. Reduced motion and `mode: 'memory'` still skip them.

  Why: a transition costs every navigation that runs one. The DOM swap waits for the browser to capture the old page on the next frame, and the page is not hit-testable while the cross-fade runs (250 ms by default), so a click in that window reaches the transition overlay instead of the page. On the catalogue app (`examples/real-bench/app`, Chromium) each route change took 14–17 ms from click to the new DOM with transitions on and 0.2–1.6 ms with them off, where Solid's router takes 0.3–0.8 ms. The default path also no longer calls `matchMedia` on every navigation.

  To keep the previous behaviour, pass `viewTransition: true` to `createRouter`. In a zero app, `export const meta = { viewTransition: true }` from the root `_layout.tsx`.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4884](https://github.com/pyreon/pyreon/pull/4884) [`3af1ad0`](https://github.com/pyreon/pyreon/commit/3af1ad0d6cf1ac90588ddcdd8fdd1f600c4f2175) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `content()` takes `searchChunkWarnBytes` (default 300 KiB) and `searchChunkErrorBytes` (default 1 MiB): the size at which one collection's search index warns and fails the build. The bounds existed in the index builder but no plugin option reached them, so a large site could not raise the 1 MiB failure. The messages now name the option to raise.

- [#4766](https://github.com/pyreon/pyreon/pull/4766) [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `llms.txt` files Zero writes now follow the llmstxt.org shape for every app and pass Lighthouse's Agentic Browsing `llms-txt` audit (an H1 and at least one Markdown link). `aiPlugin` puts a blank line between the `# name` title and the `> description` summary; lists dynamic routes and API endpoints as prose before the first `##` section (they are not fetchable URLs, and `##` sections are link lists) instead of `## Dynamic Pages` / `## API Endpoints` sections of bare bullets; and ends the file with an `## Optional` link to the `llms-full.txt` it also writes, so an app with no static page still has a link. `llmsExtra` is appended as written. Zero Content's `seo.llms` no longer writes a bare `# Title` file when no collection has a published entry; it writes nothing and warns, since a missing `llms.txt` is "not applicable" to the audit while one without links fails it.
- Updated dependencies [[`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`13f9897`](https://github.com/pyreon/pyreon/commit/13f989732a2fa85ba1212550901d0ab191e9d08a), [`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`6522f8d`](https://github.com/pyreon/pyreon/commit/6522f8d1442f80cbc313e385c5df8a20daf78bdc), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`3894bcf`](https://github.com/pyreon/pyreon/commit/3894bcfd6c00c7a43b572a66edc2b916cacaba29), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`82b200b`](https://github.com/pyreon/pyreon/commit/82b200b85c70c73b32bf5b0ede1c4304daad4772), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`daba200`](https://github.com/pyreon/pyreon/commit/daba200aa50a3548b71ffbbb421539d3c9d4517d), [`c397d94`](https://github.com/pyreon/pyreon/commit/c397d9404ad080322d7136b8067890254e093d52), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`95e806f`](https://github.com/pyreon/pyreon/commit/95e806fcb3ba59f0cfd02f48e279052ab689338b), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af), [`0de9ca5`](https://github.com/pyreon/pyreon/commit/0de9ca5bfb002927562a80a73fcfd99df8e0fe3a), [`09cb92f`](https://github.com/pyreon/pyreon/commit/09cb92f87dfd93aa900c729fa37c3dbb03501d9e), [`1389a05`](https://github.com/pyreon/pyreon/commit/1389a05d67fa4870503874e4b1feeb34ce8d7136), [`5c4ac80`](https://github.com/pyreon/pyreon/commit/5c4ac804f25a6d5824edc53d8cb0c7be20b01d97), [`f4c955e`](https://github.com/pyreon/pyreon/commit/f4c955ea66eea292e8bb8ac612bdec71fded46e8), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d), [`2dafe31`](https://github.com/pyreon/pyreon/commit/2dafe315d127373993874ea89410190b17db74cc), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`d6c8e1f`](https://github.com/pyreon/pyreon/commit/d6c8e1f07d81138bd517c175c55751c1444cb6b4), [`2c01201`](https://github.com/pyreon/pyreon/commit/2c0120190e33ff79c9d43e097240c10621660cdb), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`df5c888`](https://github.com/pyreon/pyreon/commit/df5c8882709c2f161bda3ed894e25ee59013d013), [`396de14`](https://github.com/pyreon/pyreon/commit/396de1408ba9651b9e4d47e98cbbc669113088af)]:
  - @pyreon/zero@0.55.0
  - @pyreon/router@0.55.0
  - @pyreon/runtime-dom@0.55.0
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0
  - @pyreon/head@0.55.0

## 0.54.0

### Minor Changes

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `@pyreon/zero-content/blog`: a production blog on a content collection, in four one-line route files.

  - `blogCollection()` — a `pages` collection with a dependency-free frontmatter schema (`title`, `description`, `date`, `updated?`, `slug?`, `tags?`, `cover?`, `coverAlt?`, `author?`, `canonical?`, `draft?`; unknown fields fail the build), `date` as the publish date, and `unpublished: 'omit'` by default.
  - `defineBlog({ siteUrl, title, description, … })` — `getPosts()` (published, newest first), `getPost`, `getTags` (with counts), the route components `IndexPage` (`/blog` and `/blog/page/[page]`), `PostPage` and `TagPage` (`/blog/tags/[tag]` and `/blog/tags/[tag]/page/[page]`, paginated like the index), and their `getStaticPaths` (`pagePaths`, `postPaths`, `tagPaths`, `tagPagePaths`). Drafts and future-dated posts reach no listing, tag page, tag count, page count, previous/next, related list or JSON-LD; a production build never renders an unpublished post, even under `unpublished: 'runtime'`. In development they open at their URL with a Draft/Scheduled notice.
  - `postEnd` — what follows every post, each part on or off: a call-to-action box (`cta`, off unless given), share links (`share`, on), a feed link (`feed`, on with `feedPath`) and a newsletter form (`newsletter`).
  - SEO on every page: title, description, canonical, Open Graph with `article:*`, Twitter card, and JSON-LD `BlogPosting` (post), `Blog` (index) or `CollectionPage` (tag). The builders are exported (`blogPostHead`, `blogListHead`, `blogPostingJsonLd`).
  - Pure queries (`paginate`, `postsWithTag`, `countTags`, `adjacentPosts`, `relatedPosts`, `readingMinutes`, `slugifyTag`) and components (`PostList`, `PostCard`, `PostHeader`, `PostMeta`, `TagList`, `Pagination`, `PostNav`, `RelatedPosts`, `PostEnd`, `CallToAction`, `ShareLinks`, `NewsletterForm`), plus an optional stylesheet, `@pyreon/zero-content/blog.css`, with one-class specificity and `--pyreon-blog-*` colour variables.

  Every compiled content module now exports `wordCount` (prose and code) and `excerpt` (the first paragraph as plain text), available on `CollectionEntry`. `isEntryPublished(collection, data)` answers the production publish question for one entry reached by slug.

  `getCollection` now reads one metadata chunk per collection (`virtual:zero-content/meta/<name>`: frontmatter, slug, headings, word count and excerpt, no bodies) and loads an entry's page chunk only when `render()` is called. A listing no longer downloads every entry it lists: with 15 posts, the JS that pyreon.dev's `/blog` loads fell from 929 KB to 310 KB raw (220 KB to 95 KB gzipped), and a post page now loads only its own article.

  **Breaking:** an entry's frontmatter is now the collection schema's PARSED output, not the YAML as written: defaults are applied, coercions and transforms run, and a `Date` stays a `Date` (it was serialized to an ISO string). This is what the generated `CollectionSchemas` types always promised. Code that relied on the raw shape (parsing date strings, or defaulting fields the schema already defaults) should read the schema's type instead. A schema must output plain data: strings, numbers, booleans, `null`, `Date`, arrays and plain objects.

- [#4481](https://github.com/pyreon/pyreon/pull/4481) [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `defineBlog({ views: { index, tag, post } })` renders a page type with the site's own component. Each view receives the computed page data as props (`BlogListView`: the page's posts, page number, page count, total, pager URLs, the most-used tags and the tag of a tag page; `BlogPostView`: the post, its body component, its headings for a table of contents, previous/next, related posts, the absolute URL and the preview status), while the blog keeps the queries, not-found handling, head tags and static paths. Without `views` the default markup is unchanged.

- [#4572](https://github.com/pyreon/pyreon/pull/4572) [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/zero-content/schema` exports `InferSchemaOutput<S>` in place of its local `StandardSchemaV1` namespace, and re-exports the official `StandardSchemaV1` from the types-only `@standard-schema/spec` (a new dependency). This fixes `entry.data` typing: the generated `.pyreon/content-types.d.ts` used `StandardSchemaV1.InferOutput`, which resolved to `unknown` for every schema (zod, valibot, arktype, `@pyreon/validate` and the built-in `blogSchema`); it now emits `InferSchemaOutput`, which reads `~standard.types.output` or the success branch of `validate`. The frontmatter schema guard also accepts a callable schema (ArkType). The generated file is rewritten on the next dev or build run.

  Migration: import `InferSchemaOutput` instead of `StandardSchemaV1.InferOutput` from `@pyreon/zero-content/schema` if you used it directly.

- [#4554](https://github.com/pyreon/pyreon/pull/4554) [`6788072`](https://github.com/pyreon/pyreon/commit/6788072ca16c81c31048bcfdc33945bec59f0c61) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Remove the deprecated SEO helpers `generateSitemap`, `generateRssFeed`, `toRfc822` and `generateLlmsTxt` (and their `GenerateSitemapArgs`, `SitemapPage`, `GenerateRssFeedArgs`, `RssItem`, `GenerateLlmsTxtArgs`, `LlmsTxtPage`, `LlmsTxtSection` types), and stop exporting `shortId` from `@pyreon/zero-content/plugin`. The plugin's `seo: { sitemap, rss, llms }` output is unchanged.

  What is gone with them: `generateSitemap` and `generateLlmsTxt` were pure builders that took an ARBITRARY list (`pages`, or named `sections` of titled pages) from your own build script. `seoPlugin` and `aiPlugin` build from the route files instead, so they are not drop-in replacements for a hand-assembled list.

  Migration:

  - **RSS:** import `generateRssFeed` / `toRfc822` / `RssItem` from `@pyreon/zero` (pass `origin` instead of `baseUrl`). Same generator.
  - **Sitemap from content collections:** the content plugin's `seo: { sitemap: true }` emits it. **From routes:** `seoPlugin` from `@pyreon/zero/server`. **From your own list:** `generateSitemap([], { origin, additionalPaths: pages })` from `@pyreon/zero/server` is still a pure builder; each entry takes `path` and optional `lastmod`, `changefreq`, `priority`.
  - **llms.txt from content collections:** the content plugin's `seo: { llms }`. **From routes:** `aiPlugin` from `@pyreon/zero/server`. **Custom named sections:** there is no pure builder any more. Write the few lines of markdown yourself (`# Title`, `> description`, `## Section`, `- [title](url): description`), or append them to `aiPlugin`'s output with its `llmsExtra` option.

  Upgrade: manual — move each removed import to the replacement above; no codemod, because the sitemap and llms.txt arguments change shape and a custom llms.txt section list has no one-to-one target.

- [#4156](https://github.com/pyreon/pyreon/pull/4156) [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Draft and scheduled entries stay out of every public output, and the RSS feed can carry full articles.

  - New collection options. `publishDate: '<field>'` makes an entry dated in the future unpublished until that date, the same way `draft: true` works. `unpublished: 'omit'` leaves unpublished entries out of a production build entirely: they are not bundled, not routable, and not reachable through `getEntry`. Use it on static sites. The default, `'runtime'`, keeps the previous behavior: entries stay bundled and preview mode can still show them.
  - A production build no longer lists drafts or scheduled entries in the search index, `sitemap.xml`, the RSS feed or `llms.txt`. Before this change, drafts were included in all four.
  - `PYREON_CONTENT_NOW` overrides the build's clock, so you can build the site as it will look on a future date. `isPublished(data, publishDateField?, now?)` is exported.
  - New `seo.rss` options. `path` sets the output location (for example `'blog/rss.xml'`) and also emits `<atom:link rel="self">`. `content: 'full'` renders each body to HTML in `<content:encoded>` with absolute URLs, which is what dev.to's "Publishing from RSS" and feed readers import. `limit` keeps only the newest N items. Items now carry `pubDate` and are sorted newest first, and `tags` become `<category>` elements.
  - **Breaking:** `entry.slug` from `getCollection`, `getEntry` and `getEntries` is now relative to the collection, for example `'hello'` for `src/content/blog/hello.md`. It is the same key `getEntry` accepts. Before, `getCollection` returned the content-root path (`'blog/hello'`), so `` `/blog/${entry.slug}` `` built `/blog/blog/hello`.
  - Fix: `defineContentRoute` now applies its head tags on the client. `useHead` used to run after the entry `await`, where the client has no component context, so the tags were never applied and a hydrated or client-navigated page kept the previous `<title>`.

### Patch Changes

- [#4509](https://github.com/pyreon/pyreon/pull/4509) [`41472a0`](https://github.com/pyreon/pyreon/commit/41472a0805c483d2c08291757c769cb807054b49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A callout title renders its inline code. `:::tip{title="`by`, not `key`"}` used to print the backticks; the spans now render as `<code>`, and the callout's accessible name is the title without them. An unmatched backtick stays literal.

- [#4587](https://github.com/pyreon/pyreon/pull/4587) [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A prop-derived `const` whose initializer contains JSX anywhere is now referenced, never inlined, on every path and in both backends. Examples: `const el = <img alt={props.alt} />`, `const el = props.f ? <b /> : <i />`, `const row = () => <li>{props.x}</li>`. The inlined copy was un-lowered source: it read props once and rebuilt the element (and any component state in it) on every read. The const's own JSX already binds props live. Under SSR the native backend used to inline a ternary, `&&` or function initializer that the JS backend kept, so the two backends produced different output. A const that picks a branch by a prop now picks it at setup. Write the choice where it is used, as `{() => (props.f ? <b /> : <i />)}`, or make the const a function.

  `@pyreon/zero`'s image placeholder and `@pyreon/zero-content`'s `CodeBlock` line-number gutter are now function consts, so they still follow their props under this rule.

- [#3942](https://github.com/pyreon/pyreon/pull/3942) [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency updates to the latest releases: oxc-parser 0.155, CodeMirror (autocomplete 6.20.4, language 6.13.1, merge 6.12.3, view 6.43.15), TanStack Query 5.104.5, TanStack Virtual core 3.19.6, Tiptap 3.32, Vite 8.3.4, Shiki 4.5, axe-core 4.14, @capsizecss/metrics 4.4 and the MCP SDK 1.32.1.

- [#4499](https://github.com/pyreon/pyreon/pull/4499) [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Raise the runtime dependency floors to the latest releases: oxc-parser 0.159, vite 8.3.8, TanStack Query 5.107, TanStack Virtual 3.19, TipTap 3.34, shiki 4.6, axe-core 4.14.1, magic-string 1.4.5, and the unified/mdast helpers. No API changes.

- [#4422](https://github.com/pyreon/pyreon/pull/4422) [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation and API-reference corrections (manifests feed `llms.txt` and MCP `get_api`). Every docs page and README now runs Pyreon CLIs through their scoped package (`npx @pyreon/lathe init`, not `npx lathe init`, which ran an unrelated npm package), and `pyreon doctor`'s doc-claims gate fails on an unscoped `npx` / `bunx` / `pnpm dlx` / `yarn dlx` command for one of our bins. The gate also checks the lint VS Code README's rule and category counts, the rx function count, the table feature count and the document-primitives format count. MCP `validate`'s text output now includes the column (`line 3, column 9`).

- [#4579](https://github.com/pyreon/pyreon/pull/4579) [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Messages, docs and template comments that pointed at the removed `pyreon doctor --check-*` / `--audit-tests` flags now name the `--only <gate>` form (for example the islands dev warning and the SSG audit report now say `pyreon doctor --only islands-audit` / `--only ssg-audit`). The duplicate-instance error from `@pyreon/reactivity` now says `pyreon doctor --only check-dedup` (it named a `--check-dedup` flag that never existed and that `pyreon doctor` now rejects), and the `@pyreon/native-compiler` README names `--only native-audit`.

- [#4497](https://github.com/pyreon/pyreon/pull/4497) [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Source comments no longer point at the retired `examples/docs-pyreon` and `examples/experiments` directories; the E2 rocketstyle-collapse record now lives in `.agents/guides/internals/references/experiments/`. No runtime change.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4500](https://github.com/pyreon/pyreon/pull/4500) [`357acfb`](https://github.com/pyreon/pyreon/commit/357acfb851de1f16eeb6749a252622ff53544d0b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Internal: the module-scope inline object type lifter is split into smaller functions, and `Callout` gains blank lines before its returns. Behaviour is unchanged.

- [#4591](https://github.com/pyreon/pyreon/pull/4591) [`851ed8f`](https://github.com/pyreon/pyreon/commit/851ed8f88818cdf2b791701e2a60da9ac37e2648) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A URL write no longer erases `history.state`. Without a registered router, `useUrlState` replaced the current history entry with `null` state, which wiped `@pyreon/router`'s `__pyreonIdx` stamp in any router app that did not call `setUrlRouter` (for example a Zero island). A replace now keeps the entry's state; a push still starts a new entry. `<Toc>`'s smooth-scroll hash write had the same fault and is fixed the same way.

- [#3932](https://github.com/pyreon/pyreon/pull/3932) [`7a48e20`](https://github.com/pyreon/pyreon/commit/7a48e207b860b0f259a91867698f3ed280963417) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `content.config.ts` now loads in dev even when Vite's SSR module graph evaluates a second copy of the `@pyreon/*` packages it imports. The config loader runs inside the same singleton-sentinel silent window `@pyreon/zero` already uses for its own `ssrLoadModule` calls. Before this, the sentinel threw `Multiple instances of @pyreon/reactivity detected`, the config failed to load, and collection type generation was skipped. This happened on every dev-server start of the repo's own docs site.

- [#4376](https://github.com/pyreon/pyreon/pull/4376) [`51d88db`](https://github.com/pyreon/pyreon/commit/51d88db54edc38086da97dbd6e64ca6d2cdbd2fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Highlight Swift and Kotlin code fences ([#4257](https://github.com/pyreon/pyreon/issues/4257)). The default highlighter languages now also include `swift`, `kotlin`, `xml`, `svelte`, `vue`, `nginx`, `ini` and `dockerfile`. `highlighter.langs` now adds to the default set instead of replacing it, so listing `'rust'` no longer turns off `tsx`. A fence whose language is not loaded still renders as plain text, but the build now prints one `[Pyreon]` warning per language, saying to add it to `highlighter.langs`. `text`, `txt`, `plaintext` and fences with no language do not warn.

- [#4219](https://github.com/pyreon/pyreon/pull/4219) [`1f9ffbb`](https://github.com/pyreon/pyreon/commit/1f9ffbb64cd2c6aea965315bee5cef6e3da9a782) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Markdown content is parsed in linear time. Several content regexes were quadratic on adversarial input — an unclosed `[`, `<` or `{` run, a long word with no `=` in a code-fence meta string, or `^\s*` under the `m` flag sweeping thousands of blank lines — so a 100 KB page could stall a build or the dev server for seconds. The search-index link and tag stripping, the code-fence meta and code-group label parsers, the frontmatter comment-only check and the `::: name` directive normalization now use linear scans or line-bounded patterns that produce exactly the same output.

- [#4671](https://github.com/pyreon/pyreon/pull/4671) [`8d69d1c`](https://github.com/pyreon/pyreon/commit/8d69d1cbe860b49779bac23937624ebbb5e1efbd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Search index loading no longer keeps the index alive after every `<Search>` unmounts. Before, a load that finished after the last subscriber released stored the whole MiniSearch again with nobody using it. A failed load is no longer cached either: the next search retries instead of failing until every `<Search>` unmounts. A slow load for an older catalog URL can no longer replace the current index.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A static, islands-only site (no page module runs in the browser, so the client build compiles no Markdown) now gets its search index and SEO outputs (RSS, sitemap, llms.txt): when the client build had no entries, @pyreon/zero's inner SSG build writes them into `dist/`. An index the client build wrote is still never re-emitted.
- Updated dependencies [[`cb2ea6f`](https://github.com/pyreon/pyreon/commit/cb2ea6f8a76e9b02b4072ca17d7cae331fe88854), [`2b7bd65`](https://github.com/pyreon/pyreon/commit/2b7bd65052f774038cac080e75a98f2601ae9887), [`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a687a5a`](https://github.com/pyreon/pyreon/commit/a687a5a93823d53bd65f0dafa55b5747a2d87fca), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`036d048`](https://github.com/pyreon/pyreon/commit/036d048f58c6055b925994799e7b7387ef6bd234), [`bde19d7`](https://github.com/pyreon/pyreon/commit/bde19d7426b6bdf21dddfab911969136c22676a3), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`371775a`](https://github.com/pyreon/pyreon/commit/371775af88a6db4b301351230c27ef1d2e2b2d23), [`f31485c`](https://github.com/pyreon/pyreon/commit/f31485c7eb6d1eaf402bfd6554bb9165da118012), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`457c9ce`](https://github.com/pyreon/pyreon/commit/457c9cebd6583f88cdb309f35b1dba6ae6fc8044), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`6b7085a`](https://github.com/pyreon/pyreon/commit/6b7085a6bad6e48c7a764d0f502e755ed54aaf8e), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`f1cb3b3`](https://github.com/pyreon/pyreon/commit/f1cb3b3a42824e578da8fa85a2207a16f65dddf6), [`8e3cb19`](https://github.com/pyreon/pyreon/commit/8e3cb19d59ba88747f162a2b99cd025a3ae58dcb), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`93cd37d`](https://github.com/pyreon/pyreon/commit/93cd37d41484860321335daddf3e734d0977316c), [`41472a0`](https://github.com/pyreon/pyreon/commit/41472a0805c483d2c08291757c769cb807054b49), [`eae9e20`](https://github.com/pyreon/pyreon/commit/eae9e20bdbb2190213e68963afeb732ae71bf543), [`34fc2b5`](https://github.com/pyreon/pyreon/commit/34fc2b5cbffff3edb2b84a3fc96423c804d6a9f4), [`8e9b9ac`](https://github.com/pyreon/pyreon/commit/8e9b9acce45a76ac3a9b8eb5bd55bd4c159ae1a9), [`bed3ef0`](https://github.com/pyreon/pyreon/commit/bed3ef0fc388e45f2baf0641554770c3b19b86d9), [`0e5acc1`](https://github.com/pyreon/pyreon/commit/0e5acc144e3bd34aead7c7bc5c49b303ed163f01), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`871f6f0`](https://github.com/pyreon/pyreon/commit/871f6f0925f4793441138947c8834fe0b6b426d2), [`c21ab54`](https://github.com/pyreon/pyreon/commit/c21ab54734096ac2613f998f5eba3f05dfe8c094), [`f854ab0`](https://github.com/pyreon/pyreon/commit/f854ab0432c2c1b353ea8b4b90d0aa88afde8311), [`02da900`](https://github.com/pyreon/pyreon/commit/02da900bf63421da6d2bcea6a45c1dfa43691168), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`0d8dcb0`](https://github.com/pyreon/pyreon/commit/0d8dcb02f4d8e02eb10e74128a08778a121640a9), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`ee2ceac`](https://github.com/pyreon/pyreon/commit/ee2ceaca63005c306834a67f712432345cd45441), [`e1c1ae7`](https://github.com/pyreon/pyreon/commit/e1c1ae7a01ff948b1ebc393601cd3e983512706c), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a8d60d3`](https://github.com/pyreon/pyreon/commit/a8d60d3c2262bf85b8bd994132b43c0aa9d9a5d1), [`25481e6`](https://github.com/pyreon/pyreon/commit/25481e68be63b4bec399434dd62e40d94d9dac0f), [`aae80e5`](https://github.com/pyreon/pyreon/commit/aae80e5067b8e172113d7f23a90c03a084eb7f1d), [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8), [`776553c`](https://github.com/pyreon/pyreon/commit/776553c08275c9d4591443ee56f8e61023a070c8), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`6572180`](https://github.com/pyreon/pyreon/commit/657218094153dbd5d6a0d0d6dca7398b13803412), [`993da4e`](https://github.com/pyreon/pyreon/commit/993da4e176bbd4d692b6b7fc19b6a7c60fc25d43), [`b1f9bfe`](https://github.com/pyreon/pyreon/commit/b1f9bfe4a5200225b6076044d310b1fcc2d0383e), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`8199a5c`](https://github.com/pyreon/pyreon/commit/8199a5c5f9252139504dd3a026de973c77e92ade), [`ed925ac`](https://github.com/pyreon/pyreon/commit/ed925ac8a0b8f49e0fbade1438cfb2de0e20d1e4), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0902367`](https://github.com/pyreon/pyreon/commit/0902367dc7c94b66247e7e9e837f604b971644e1), [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`a070ccc`](https://github.com/pyreon/pyreon/commit/a070ccc135f0c492010f670d21e45d3abb17bb09), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`c5b8883`](https://github.com/pyreon/pyreon/commit/c5b88831f5fae4dfeef3da5beb309cd2fd674b14), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`ab90ebc`](https://github.com/pyreon/pyreon/commit/ab90ebc06667adb17efd936df98ffd1067f48527), [`7bb39b4`](https://github.com/pyreon/pyreon/commit/7bb39b4076d20e95b2cd0a05c43650a53e2d0e87), [`9627463`](https://github.com/pyreon/pyreon/commit/962746396dcd5d2f7b6dc951088f22dd899284b9), [`09262fa`](https://github.com/pyreon/pyreon/commit/09262fa053d7c995f64bb26e351b7f7492f16c30), [`3acf603`](https://github.com/pyreon/pyreon/commit/3acf60374e846db9d16e3b5906d4488c5dbe3038), [`0743754`](https://github.com/pyreon/pyreon/commit/0743754b227be5e0aaaef5000a123c0191c0f192), [`40ad39b`](https://github.com/pyreon/pyreon/commit/40ad39b5f1d3d3ee9f30124cd78869c4013e5d71), [`700a06c`](https://github.com/pyreon/pyreon/commit/700a06c75804dd488000db0cb7716f421d997823), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`9c4a292`](https://github.com/pyreon/pyreon/commit/9c4a2921c0c1d8f9af426948d144c32df85f7c68), [`2575f71`](https://github.com/pyreon/pyreon/commit/2575f710fa2e1146461405c4771d45408fac4dc5), [`42343f4`](https://github.com/pyreon/pyreon/commit/42343f44de58e4ec797c1cd02685833bd4515c11), [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5), [`d9ca85b`](https://github.com/pyreon/pyreon/commit/d9ca85b69ffe1289c8fa4d88e2afa9be4fc766c0), [`fb2f90b`](https://github.com/pyreon/pyreon/commit/fb2f90bf1f2c63d7cbd4508e65d4299c6966ff8e), [`f84ebc7`](https://github.com/pyreon/pyreon/commit/f84ebc7919cde856440cf0771c843eb735563d55), [`0c0bf63`](https://github.com/pyreon/pyreon/commit/0c0bf630656d09aea58774fe4333defeaec56f71), [`69d2827`](https://github.com/pyreon/pyreon/commit/69d282718603be3ec4ecc6a9c6cff47ec4d67875), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`a0658bc`](https://github.com/pyreon/pyreon/commit/a0658bc295a6890010f96fd3ed8eb4a1bf539283), [`2979e47`](https://github.com/pyreon/pyreon/commit/2979e47ade6278c73a0f50ba5120bef21cb01139), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`3e3bb3f`](https://github.com/pyreon/pyreon/commit/3e3bb3f5f01f7b628fdac1b1bfef48550504abd4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`143e288`](https://github.com/pyreon/pyreon/commit/143e2887ff318a8e0842774eb2e320f085253400), [`c3bd80c`](https://github.com/pyreon/pyreon/commit/c3bd80c467ce940c0298ab6b85eabb5fd0463ef6), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`4c56327`](https://github.com/pyreon/pyreon/commit/4c5632769f5df19db831799298b3713577751957), [`929cc6f`](https://github.com/pyreon/pyreon/commit/929cc6f7f074ef9d910f91984bef4293a48f613b), [`ee253f5`](https://github.com/pyreon/pyreon/commit/ee253f5e763e60a1802511c4763be2d2874deec9), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`5ac3683`](https://github.com/pyreon/pyreon/commit/5ac3683659150fbe2f6c232f9e2303dda1a5ac62), [`5962200`](https://github.com/pyreon/pyreon/commit/59622007df4fbcebb33c64d7ae0be19133aaeac9), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`7cf23ff`](https://github.com/pyreon/pyreon/commit/7cf23ffe9cc7ced5d684b1faf84c2dff1226946c), [`48d97f8`](https://github.com/pyreon/pyreon/commit/48d97f801ac5d7bea124f246d7939d8347433535), [`b8ff5dc`](https://github.com/pyreon/pyreon/commit/b8ff5dcc6a724d5c635e2f3af4f8011dde025d0a), [`4f8415c`](https://github.com/pyreon/pyreon/commit/4f8415c7bbadf5bacee1378ff3424a68cb075f8a), [`330bafd`](https://github.com/pyreon/pyreon/commit/330bafdeb0476c50a5a00404c2dab32b0cfb0361), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`2b64691`](https://github.com/pyreon/pyreon/commit/2b64691ad58e3e22b5502dc9d8ba3ee117f44c58), [`282ed1a`](https://github.com/pyreon/pyreon/commit/282ed1ae49ab3f6be24cdcc290de97654ab42c2b), [`e314cc6`](https://github.com/pyreon/pyreon/commit/e314cc619da7e5a2064681047fee5509581ef02d), [`6788072`](https://github.com/pyreon/pyreon/commit/6788072ca16c81c31048bcfdc33945bec59f0c61), [`2298954`](https://github.com/pyreon/pyreon/commit/2298954b3f6539db6bd1a1da06ba7f93bf9707fd), [`f6f3609`](https://github.com/pyreon/pyreon/commit/f6f360978249302ecff14c820192ad302d94851b), [`a6ca513`](https://github.com/pyreon/pyreon/commit/a6ca513ed9eb3d2ca00568ceb6c06bf26f4d4d66), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`39242af`](https://github.com/pyreon/pyreon/commit/39242af07e2a192db33a5a1e92f4c89b08f88a6c), [`a595f13`](https://github.com/pyreon/pyreon/commit/a595f1330ed096df4c7fa73cdc3c0d498845729d)]:
  - @pyreon/zero@0.54.0
  - @pyreon/runtime-dom@0.54.0
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
  - @pyreon/head@0.54.0
  - @pyreon/router@0.54.0

## 0.53.0

### Patch Changes

- [#3863](https://github.com/pyreon/pyreon/pull/3863) [`283d3bf`](https://github.com/pyreon/pyreon/commit/283d3bffd8cbd27fa00db4589a6822e81f71208a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Replace the legacy frontmatter test oracle dependency with versioned compatibility fixtures, removing the test-only sprintf-js dependency chain.
- Updated dependencies [[`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`2c98031`](https://github.com/pyreon/pyreon/commit/2c980310b388ecc18d7812a418d836dd20afc060), [`62e0aad`](https://github.com/pyreon/pyreon/commit/62e0aadfc0565ba64fd59da61338fd6061c3da14), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d), [`8fa9de5`](https://github.com/pyreon/pyreon/commit/8fa9de5d22fdc2848e813dd114972092c8fb554d)]:
  - @pyreon/runtime-dom@0.53.0
  - @pyreon/core@0.53.0
  - @pyreon/reactivity@0.53.0
  - @pyreon/router@0.53.0
  - @pyreon/zero@0.53.0
  - @pyreon/head@0.53.0

## 0.52.0

### Minor Changes

- [#3714](https://github.com/pyreon/pyreon/pull/3714) [`4188e73`](https://github.com/pyreon/pyreon/commit/4188e73e27514dcc22c7f1e05fbaee08a5dae426) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Drop four runtime dependencies from `@pyreon/zero-content` in favour of small first-party implementations: `gray-matter` (frontmatter split + parse), `fast-glob` (the `src/mdx/` scan), `unist-util-visit` (the remark-plugin tree walker) and `mdast-util-to-string` (declared but never imported). YAML is now read by `yaml` — the parser `@pyreon/lathe` already ships — with timestamps and `<<` merge keys enabled as js-yaml had them, and the 214 pages of the docs site compile byte-identically before and after.

  Behaviour changes, all at the edges: numbers follow YAML 1.2 (`010` → 10 not 8, `1:30` and `1_000` stay strings); `---js` frontmatter is refused instead of `eval`ed; frontmatter that is not a mapping (a bare scalar, a list) throws with a clear message instead of becoming the page's `data`; a control character inside a `#` comment or a DEL inside quotes now throws; the `src/mdx/` scan returns files in sorted order and does not follow a symlink back to its own ancestor. `parseFrontmatter` is exported from `@pyreon/zero-content/plugin` so page emitters can test against the reader that consumes their output; `@pyreon/lathe`'s docs tests now do.

- [#3658](https://github.com/pyreon/pyreon/pull/3658) [`92b8701`](https://github.com/pyreon/pyreon/commit/92b87011683004bcbb26641fd9a38dd0b0414a55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add signed cookie sessions (`@pyreon/zero/session`: `sessionMiddleware`, `getSession`, `useSession`, `requireUser`), preview / draft mode (`@pyreon/zero/preview`: `createPreviewHandler`, `previewMiddleware`, `isPreview`), and `reportWebVitals` (`@pyreon/zero/web-vitals`, plus `sendToBeacon` / `webVitalsEndpoint`).

  Any response that reads or writes the session is marked `Cache-Control: private, no-store` and is never ISR-cached, even with a custom `cacheKey`. `createISRHandler` bypasses its cache for preview-mode visitors, and `@pyreon/zero-content`'s `getCollection(name, { request })` includes drafts for a verified preview request.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3753](https://github.com/pyreon/pyreon/pull/3753) [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Dependency refresh to latest. `@pyreon/dnd` moves to `@atlaskit/pragmatic-drag-and-drop` 4 and `-hitbox` 3 (the auto-scroll adapter already required core 4, so v3 core would have been installed twice). Runtime deps of the other packages move to their latest in-major releases (`oxc-parser` 0.152, `magic-string`, `@tanstack/query-*` 5.104, CodeMirror, tiptap, `yjs`, `sharp`, `vite`, …).

- [#2704](https://github.com/pyreon/pyreon/pull/2704) [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external dependencies to latest across the workspace: tanstack query/virtual patches, tiptap 3.29.2, codemirror view 6.43.8, shiki 4.4.2, elkjs 0.12, yjs 13.6.32, MCP SDK 1.30, oxc 0.143, magic-string 1.1.0, pragmatic-drag-and-drop 2.0.2, and tooling (vite 8.2.0, playwright 1.62.1 — both previously held back by upstream bugs now fixed). `@pyreon/testing` widens its `@testing-library/jest-dom` peer to `^6.0.0 || ^7.0.0` (v7 verified). TypeScript stays capped `<7.0.0` (TS7 removed the classic Compiler API); `@tanstack/table-core` stays on v8 (v9 is a structural API rewrite that would break `@pyreon/table`'s public options surface — tracked as its own migration).

- [#3776](https://github.com/pyreon/pyreon/pull/3776) [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Show a visible error when a loaded Example component fails to render, and keep sibling examples interactive.

  Mark generated static 404 pages so the client mounts the requested route instead of hydrating a fallback from a different route. This prevents duplicated 404 content and stale fallback loader data on catch-all and dynamic routes.

  Render the first resolved loader data for leaf routes without a pending component. Preserve the pending component's minimum display interval when configured.

  Add a diagnostic explaining first-loader data that remains empty on affected router versions, including the upgrade path.

- [#3675](https://github.com/pyreon/pyreon/pull/3675) [`153bb4b`](https://github.com/pyreon/pyreon/commit/153bb4b7da3d3b13d61aa588c6302d4ca7650948) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Accuracy fixes found by a docs audit:

  - `@pyreon/zero-content`: a directive opener with bare text after the name (`:::caution Title`, `:::details Label`, `:::math inline`) now warns for ANY name, not only the five callout types — an unknown name never became a directive, so it shipped as literal `:::caution …` text with no diagnostic. `:::math`, `:::mermaid` and `:::details` no longer emit a spurious "Unknown callout directive" warning.
  - `@pyreon/loom`: `loom --help` now lists `dev` (it was missing) and files `--json` under `scan`, where it applies.
  - `@pyreon/cli`: `pyreon loom` help and docstring name all three loom commands (`scan`, `dev`, `build`).
  - `@pyreon/lint`: `prefer-canonical-primitive` no longer cites a stale primitive count; `prefer-isserver`'s JSDoc no longer claims the rule is not auto-fixable.

- [#3149](https://github.com/pyreon/pyreon/pull/3149) [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Example>` reports a failed chunk load instead of showing its skeleton forever

  `beginLoad` had no rejection handler, so an import failure left the example in its loading skeleton permanently — no error state, no console output a reader would connect to the blank box, and an unhandled rejection as the only trace. The two resolution failures (unregistered path, missing default export) already set the error state; the LOAD failure had no path to it, which is the one case that cannot be diagnosed from the page.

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

- [#3674](https://github.com/pyreon/pyreon/pull/3674) [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Documentation-only: filled in manifest `api[]` gaps against each package's real `src/index.ts` exports. No runtime behavior changes.

  Notable additions: `@pyreon/hooks`'s 10 web-half hooks that had no manifest entry (`useGeolocation`, `useMap`, `useWebSocket`, `useAuth`, `usePush`, `usePayments`, `useDatabase`, `useCrashReporter`, `useAppState`, `setCrashTransport`); `@pyreon/http`'s typed error hierarchy, URL/transport utilities, and `defineEndpoint`; `@pyreon/router`'s active-router, link-classification, redirect-safety, and loader-serialization utilities; `@pyreon/reactivity`'s `registerSingleton`/context-owner APIs and `defineCrossModuleState`; `@pyreon/core`'s `Defer`, `registerErrorHandler`/`reportError`, `isClient`/`isServer`; `@pyreon/zero`'s theme system, locale runtime, `Meta`, typed-routes codegen, and `generateRssFeed`; `@pyreon/zero-content`'s remaining docs components (`Details`, `Tabs`, `PropTable`, `APICard`, `CompatMatrix`, `PackageBadge`, `Mermaid`, `Math`, `Sidebar`, `Breadcrumbs`, `PrevNext`, `Toc`, `Playground`, `Search`/`useSearch`, `getEntry`/`getEntries`); `@pyreon/form`'s `<Form>`/`<Submit>` components; smaller additions to `@pyreon/store`, `@pyreon/validate`, `@pyreon/validation`, `@pyreon/a11y`, `@pyreon/i18n`, `@pyreon/code`, `@pyreon/feature`, `@pyreon/charts`, `@pyreon/hotkeys`, `@pyreon/virtual`, `@pyreon/sync`, and `@pyreon/server`.

  Also corrected an inaccurate claim in `@pyreon/zero`'s `i18nRouting` manifest entry: it said components read the detected locale via `createLocaleContext`, but nothing in the framework reads `req.__localeContext` back out today — the working app-facing API is `useLocale()`/`setLocale()`. Verified `@pyreon/reactivity`'s `onCleanup` documentation is accurate (not outdated as initially suspected) via `effect.test.ts`'s explicit "onCleanup outside an effect is a silent no-op" test.

  `packages/tools/mcp/src/api-reference.ts` is the generated output of `bun run gen-docs` reflecting the above.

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

- [#3191](https://github.com/pyreon/pyreon/pull/3191) [`106f953`](https://github.com/pyreon/pyreon/commit/106f953632083172d07b12a2f054a18f58626c20) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stop dropping text from rendered markdown — three independent causes.

  **1. `~~strikethrough~~` was dropped.** It parses to an mdast `delete` node,
  which `emit-jsx` had no arm for, so it fell to the unhandled-node default —
  which drops the subtree. Pages that write `~~the old claim~~ Here is why it no
  longer holds` rendered the explanation with its subject missing.

  **2. A single `~` meaning "approximately" could strike out whole paragraphs.**
  GFM's default treats `~x~` as strikethrough, so two "approximately" figures in
  one paragraph paired up and wrapped everything between them — across line
  breaks — in a `delete` node, which cause 1 then dropped. `remark-gfm` now gets
  `singleTilde: false`; `~~text~~` is unaffected.

  **3. `remark-directive` claimed `:word` in ordinary prose.** An inline text
  directive was also unhandled, so `display:none` lost `none` and `map 1:1 to
  every target` lost a `1`. Inline (`:name`) and leaf (`::name`) directives now
  render as the source text — the container (`:::name`) forms the callouts and
  code groups use are untouched.

  Measured across Pyreon's own docs: 11 of 207 pages were dropping text, and the
  compiler had been warning about every one of them on every build.

- [#2755](https://github.com/pyreon/pyreon/pull/2755) [`b0761a2`](https://github.com/pyreon/pyreon/commit/b0761a24e1a27e66eb7daed9bb53aeed693bd30b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fixed three README examples that imported symbols which do not exist.

  - **`@pyreon/native-router-swift` / `-kotlin`** taught `import { RouterProvider, RouterView, Link, useNavigate } from '@pyreon/router'`. `Link` has never existed — the export is `RouterLink`. Both blocks also used `createRouter` without importing it.
  - **`@pyreon/server`** taught `import { pyreon } from '@pyreon/vite-plugin'`, which is a **default** export. Every other README in the repo had it right.
  - **`@pyreon/zero-content`** taught `import { registerExamples } from '@pyreon/zero/client'` — it lives in `@pyreon/zero-content`, and the block imported it from both, aliasing the real one to dodge a clash with the import that does not exist.

  None was reachable by an existing gate (native packages are manifest-exempt; none of the blocks was opted into `check-doc-examples`). A new `check-readme-imports` gate now compiles every `@pyreon/*` symbol a package README tells you to import — 603 symbols across 119 packages — and fails on `TS2305`/`TS2724`/`TS2614`.

- [#3616](https://github.com/pyreon/pyreon/pull/3616) [`c0181b3`](https://github.com/pyreon/pyreon/commit/c0181b3a6b921bac4f554e6bb33173072071832d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero-content): clicking the search backdrop closes the search dialog

  A click on the dimmed area around `<Search>`'s dialog did nothing, so the only ways out were Escape and the Close button. The backdrop now closes it and returns focus to where it was, as the Close button does. Clicks inside the dialog still leave it open.

- [#3767](https://github.com/pyreon/pyreon/pull/3767) [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Build the development search index from markdown transforms without executing page modules or their application dependencies. This preserves static search metadata while avoiding unrelated module effects and dependency waits during indexing.

- [#3654](https://github.com/pyreon/pyreon/pull/3654) [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - - `@pyreon/zero` (images): optimized image files are named `<name>-<hash>-<width>.<format>`. They were unhashed while served with year-long `immutable` caching, so a changed image stayed stale in browsers, and two images with the same file name in different folders overwrote each other. Variants now encode concurrently, are cached across builds in `node_modules/.cache/pyreon-zero-images/`, go straight to the bundle instead of through a temp file in the output directory, and widths that clamp to the source width produce one file instead of duplicates. A variant that fails to encode still falls back to the original bytes, but now logs which image and format failed.
  - `@pyreon/compiler` / `@pyreon/zero`: route parameters may contain hyphens. `[post-id].tsx` used to be treated as a static segment, so the page was only reachable at the literal URL `/posts/[post-id]`.
  - `@pyreon/zero-content`: heading ids keep letters from every script. A CJK heading got an empty id and Czech `Úvod` became `vod`; now they get `入门` and `úvod`. A heading with no letters or digits gets `section` (numbered when repeated) instead of an empty id.

- [#3464](https://github.com/pyreon/pyreon/pull/3464) [`b0de684`](https://github.com/pyreon/pyreon/commit/b0de6844fe5d857d9f3444d6f0c103e6dba060f6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix four silent failures in the content pipeline

  **Every page shipped a duplicate search entry with a broken URL.** The
  transform hook indexes a page under its collection-relative slug but
  cached the markdown pipeline's own root-relative one. The `has(slug)`
  guard therefore compared two different strings, never matched, and
  stashed the same page again — once as `a`, once as `docs/a`, whose URL
  resolves to `/docs/docs/a` and 404s. An SSG build transforms every page
  at least twice (the outer client build plus the inner SSR sub-build), so
  this affected every page of every content site, with the correct entry
  sitting beside the broken one. Both paths now derive the slug from one
  helper.

  **Frontmatter validation was inert under Zod 4.** Zod 4 replaced
  `_def.typeName` with `_def.type` and made an object schema's `shape` a
  plain object rather than a function, so `isZodObjectSchema` returned
  false for every schema and every collection silently fell back to the
  permissive artifact — no required-key warning, no type checking, no
  unknown-key squiggle. Both versions' internals are now read, and the
  existing v3 spec still passes, so the support is genuinely dual.

  **`:::details[Label]` rendered its label twice.** The extractor reads the
  directive-label marker from either the paragraph or its first inline
  child; the filter that removes that paragraph from the body checked only
  the child placement. With a paragraph-marker parser the summary was
  lifted correctly AND left in the content.

  **A missing search index reported a DOCTYPE error.** Every static host
  answers a missing file with its SPA fallback — a 200 carrying
  `index.html` — so `res.ok` was true and `.json()` threw
  `Unexpected token '<', "<!DOCTYPE "...`, naming a doctype for a file that
  was never written. It is reachable in production: the catalog is emitted
  only when at least one collection produced entries. The loader now says
  what arrived and names both likely causes.

- Updated dependencies [[`089064b`](https://github.com/pyreon/pyreon/commit/089064b8f9c98b297b2f7897a3721695be6cd1d2), [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338), [`d5f19b9`](https://github.com/pyreon/pyreon/commit/d5f19b9700962305b1cc4fd0e5da603ec884e759), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`8563e97`](https://github.com/pyreon/pyreon/commit/8563e97ee5fd91daa6d74547c712ae6b71cffb47), [`fdd4dc2`](https://github.com/pyreon/pyreon/commit/fdd4dc2aef317b1c177f9751fcffb6d88554ff92), [`ddf1cd6`](https://github.com/pyreon/pyreon/commit/ddf1cd6ab111ea756a2f76a524a1e2bc5c576e90), [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`9045709`](https://github.com/pyreon/pyreon/commit/9045709020995c37692eb2a9a6ecd65f6b8c6e30), [`57b94ed`](https://github.com/pyreon/pyreon/commit/57b94ed8cd4b2aa9d5bd16e52d39edcdb7056c62), [`1c70f68`](https://github.com/pyreon/pyreon/commit/1c70f68b69a7e9f60eb7d565bf8797a155353743), [`99a1888`](https://github.com/pyreon/pyreon/commit/99a188821c005c4750c3daf98fd2d0863a0e3b58), [`e56abb6`](https://github.com/pyreon/pyreon/commit/e56abb6b44873164473b085e0e64838e7d9e7012), [`6bf2770`](https://github.com/pyreon/pyreon/commit/6bf2770d8d25e02aa853ac249b6c07923dac001d), [`ea669a1`](https://github.com/pyreon/pyreon/commit/ea669a11028d7067e80b8c59bb2f5d35d5cbda1b), [`1d74edc`](https://github.com/pyreon/pyreon/commit/1d74edc1b85c22714b9ee4b86e8fa9228be2ca93), [`96426be`](https://github.com/pyreon/pyreon/commit/96426bef7ac3c86cf60ab898813dde449b1b0954), [`b7bd8e8`](https://github.com/pyreon/pyreon/commit/b7bd8e86a8eb9f5fbcd3e145f467e0789ab6c3d0), [`fc0f445`](https://github.com/pyreon/pyreon/commit/fc0f445c4bf32e5b04355fa17ec5a938e9a05448), [`9f02726`](https://github.com/pyreon/pyreon/commit/9f0272677bd083fb50998335257e31e44766e85d), [`cc455e8`](https://github.com/pyreon/pyreon/commit/cc455e84d9ed7d682d963d44b25cd3c4bb89c7c8), [`6a7c0f1`](https://github.com/pyreon/pyreon/commit/6a7c0f1bb21f285fce47fe67492ce9a14c20fd6a), [`1431b7b`](https://github.com/pyreon/pyreon/commit/1431b7bc0f5e3b984ba2884674c8b998b0131bb4), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`a6e9c1a`](https://github.com/pyreon/pyreon/commit/a6e9c1a428aaec7de6d6ecd76e7601d2c7f41b48), [`4b40ea0`](https://github.com/pyreon/pyreon/commit/4b40ea0a0b88b467c61c737f385a3253c946368f), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`4234788`](https://github.com/pyreon/pyreon/commit/423478813e018e7974b1dbd07525772cc5164754), [`43d769d`](https://github.com/pyreon/pyreon/commit/43d769d04237ece6e20b90a4499bed14c2b3b03e), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`1a7ca7e`](https://github.com/pyreon/pyreon/commit/1a7ca7ef1f982e43e2564e805a980d0a45385b73), [`c0e9e9c`](https://github.com/pyreon/pyreon/commit/c0e9e9cad5ac2cd077ca00fcd51648cee47d9fa5), [`18bc355`](https://github.com/pyreon/pyreon/commit/18bc355db06ba5f8e2eabcc6a5e68d82387d3b95), [`88e7dff`](https://github.com/pyreon/pyreon/commit/88e7dffbba6223c776e47bb01a0600fedf8f2fab), [`cb15c01`](https://github.com/pyreon/pyreon/commit/cb15c012632b66ea26b777087251aa906006a168), [`75a47dd`](https://github.com/pyreon/pyreon/commit/75a47dd93736933a941109d9a844099a54bdf58a), [`cf50c79`](https://github.com/pyreon/pyreon/commit/cf50c79668fa46510df17f76906520c53d6e0e4a), [`bdee35d`](https://github.com/pyreon/pyreon/commit/bdee35d2915b34a31dbf3a7e184bccaf4a014a07), [`2b12889`](https://github.com/pyreon/pyreon/commit/2b12889546e64765a9c83c961e64c236f7b6dd76), [`80135d8`](https://github.com/pyreon/pyreon/commit/80135d80f82ea0f5f1c25da1f44512b8214529ea), [`8c8c43d`](https://github.com/pyreon/pyreon/commit/8c8c43deeb2b68a4d8b29ffdfe3890f7df94a888), [`0c77007`](https://github.com/pyreon/pyreon/commit/0c770074bd90515a3203bf41d1bd8bf5e3f01bef), [`ce16224`](https://github.com/pyreon/pyreon/commit/ce1622481cb8e11f3d2abe8df1cc290003018a13), [`f2194d5`](https://github.com/pyreon/pyreon/commit/f2194d544ca7fc10dcc64b2aeb1c97dc923eabfe), [`e6b70a5`](https://github.com/pyreon/pyreon/commit/e6b70a5c80ed7c9f338a6a750296ebe89e9dd9c2), [`cbd6459`](https://github.com/pyreon/pyreon/commit/cbd6459970423b7f7d94883685ae7c753895f1d9), [`ec0aff6`](https://github.com/pyreon/pyreon/commit/ec0aff6672efcac6f135b1f32b0b7e72e96db08c), [`ce819ca`](https://github.com/pyreon/pyreon/commit/ce819cadd41f50af25200da1cc130a35c52ab523), [`b47e041`](https://github.com/pyreon/pyreon/commit/b47e041753e57fb38a26c1a57f15349c770c2727), [`ea4e50a`](https://github.com/pyreon/pyreon/commit/ea4e50ab7d97d84f2bd5518ea747280c34805611), [`c8c47f7`](https://github.com/pyreon/pyreon/commit/c8c47f7c1b1853c4fde3247d5d7618cab03b6c4f), [`9fe7be2`](https://github.com/pyreon/pyreon/commit/9fe7be2e14c2e42c79bd9267c410b9b4ebcc7676), [`fc0d636`](https://github.com/pyreon/pyreon/commit/fc0d636583d09a649c95d308d59b815a96a76a79), [`0764bf0`](https://github.com/pyreon/pyreon/commit/0764bf02cb3cc21881fbdebeabab9df35e13b7d7), [`8a855d5`](https://github.com/pyreon/pyreon/commit/8a855d54a758f19d912152acc23beebb82c5ab14), [`d114ff8`](https://github.com/pyreon/pyreon/commit/d114ff8c83ac98acb0c421d0ee3217e43d4d713b), [`c9e2e3e`](https://github.com/pyreon/pyreon/commit/c9e2e3e44c5f1a1b00cdd2861b8b5bfa48cdded4), [`f8d6aae`](https://github.com/pyreon/pyreon/commit/f8d6aae6083c37a4d4aecde91d51979a1d3a5694), [`50d9324`](https://github.com/pyreon/pyreon/commit/50d93245d8e28ba0a3c8217bd83a50d3dd6719d3), [`317367a`](https://github.com/pyreon/pyreon/commit/317367a9ade57b9aefd036441ebb397c8e3d1dc2), [`5c5e246`](https://github.com/pyreon/pyreon/commit/5c5e246832453a94e5ce112d11c9109d800d2889), [`384cb23`](https://github.com/pyreon/pyreon/commit/384cb23669ef897b74206c9441b8982a71729367), [`5867cca`](https://github.com/pyreon/pyreon/commit/5867cca15becbf4811effac32e81bdb3dc0a0d86), [`600f763`](https://github.com/pyreon/pyreon/commit/600f763fbd41493dd72812d875696a0ab3f2c623), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`773f9df`](https://github.com/pyreon/pyreon/commit/773f9dfaafaed05a06b252b1f83a0f7d970dbb8d), [`3dba9dc`](https://github.com/pyreon/pyreon/commit/3dba9dceec5dc96c34686b70604b6d79939655a2), [`d98b60d`](https://github.com/pyreon/pyreon/commit/d98b60d48ec42e1cf4cc6f22e20262000384676a), [`e44dcc7`](https://github.com/pyreon/pyreon/commit/e44dcc7124a5617f95ddb69786be262a35280d5f), [`768f104`](https://github.com/pyreon/pyreon/commit/768f104018ced7568dde1c99990a21c273e924ec), [`87b581a`](https://github.com/pyreon/pyreon/commit/87b581a6a28433116c9a6c8364fbb8e3cab15760), [`0d4ebbf`](https://github.com/pyreon/pyreon/commit/0d4ebbf8a0c2ed015ee5fd29ff772cf66e7e0eb2), [`0e434c8`](https://github.com/pyreon/pyreon/commit/0e434c89a2d317a2862d56cc8d1e623a68d9b332), [`5493aa8`](https://github.com/pyreon/pyreon/commit/5493aa818aa3943c429ff37a35b2262401e4ecac), [`78f9652`](https://github.com/pyreon/pyreon/commit/78f965269befa8060db6661e9ce586f3d10c5337), [`80e2ce2`](https://github.com/pyreon/pyreon/commit/80e2ce2a77551338b3bf58c5bb6ef88236e5e285), [`6b84f8a`](https://github.com/pyreon/pyreon/commit/6b84f8aeca2303abb29e4a70b35cc664f790d256), [`db410a0`](https://github.com/pyreon/pyreon/commit/db410a0c599fde5df971c2d4ba3d95e18f7f62fb), [`a0611c4`](https://github.com/pyreon/pyreon/commit/a0611c4d5a9afa2472502f5d932e1ac152861e1e), [`b030408`](https://github.com/pyreon/pyreon/commit/b0304087973b540fa75fc0d627fd3a1dd120d1c1), [`4f75a72`](https://github.com/pyreon/pyreon/commit/4f75a72ebbc4223a88d9ffc2ce950d962aa973a4), [`c52e915`](https://github.com/pyreon/pyreon/commit/c52e915f03b8f7322a5e993ee50e8dfb653e8b58), [`f904416`](https://github.com/pyreon/pyreon/commit/f9044167f2716c658cc8b68fa2c1bde763ce328e), [`9593fbc`](https://github.com/pyreon/pyreon/commit/9593fbc44375cc00f57865790a798bd53e479551), [`7c0d3cb`](https://github.com/pyreon/pyreon/commit/7c0d3cb9c7f158a0ce308fea3da9a7b487635b9a), [`24c4019`](https://github.com/pyreon/pyreon/commit/24c4019d3e2527bf063d65d62bf574b00965d1e4), [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d), [`c5c44b8`](https://github.com/pyreon/pyreon/commit/c5c44b811a413688d34bd96ee7dda367d75d8b03), [`e5b71bd`](https://github.com/pyreon/pyreon/commit/e5b71bd064c94914001644f1bbafafc3c2b97559), [`d0e57b2`](https://github.com/pyreon/pyreon/commit/d0e57b27ccbf9b4b90521235186a003f3d6bc3ca), [`6c9e618`](https://github.com/pyreon/pyreon/commit/6c9e6189660eee8d672825d6b6fc905155db2f9e), [`531d7a1`](https://github.com/pyreon/pyreon/commit/531d7a1c6294624c7e0ac63919d6bb4a70386c07), [`7255d9f`](https://github.com/pyreon/pyreon/commit/7255d9f9bf04eb4a2424c89de9e051ee0cd50937), [`a693a0f`](https://github.com/pyreon/pyreon/commit/a693a0f606597896da19d91d65cd6b7dfa447ec2), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`fabd888`](https://github.com/pyreon/pyreon/commit/fabd888ac865155a5af687f1706bf918c6419f19), [`5c60743`](https://github.com/pyreon/pyreon/commit/5c60743c32bac8c46279fccacc5a51126b183832), [`5438e9a`](https://github.com/pyreon/pyreon/commit/5438e9a7496e4c6e5dac43bc03ab90459d147a59), [`0b2edfc`](https://github.com/pyreon/pyreon/commit/0b2edfc24f106f765bd356c2a572bcae0b75d8d0), [`f84675f`](https://github.com/pyreon/pyreon/commit/f84675fb134fe96c7d76c1631f754954816183bd), [`5af143d`](https://github.com/pyreon/pyreon/commit/5af143d746be81a4a0d688243f123d532c455553), [`2bef24d`](https://github.com/pyreon/pyreon/commit/2bef24df3d5c86d709509906d4d1e831357b41c6), [`f8ee02a`](https://github.com/pyreon/pyreon/commit/f8ee02aadb4c1fa2c223201f8f2480a143341e42), [`37902b5`](https://github.com/pyreon/pyreon/commit/37902b5117083680c958b9ecf37af8572a126223), [`b689ffd`](https://github.com/pyreon/pyreon/commit/b689ffd0b004a387591c912479f080442ffce49b), [`f4e9268`](https://github.com/pyreon/pyreon/commit/f4e9268a750318ceb5f7d2dc40c185a53e6b5299), [`086ca67`](https://github.com/pyreon/pyreon/commit/086ca67dd5219a7e80111c2c62c301be4263f535), [`967f78b`](https://github.com/pyreon/pyreon/commit/967f78b1c1d87d1eac156b1d122d27e772734330), [`c26fcef`](https://github.com/pyreon/pyreon/commit/c26fcef861ec794ca7f0e0b2163d84f7b58c0866), [`214097a`](https://github.com/pyreon/pyreon/commit/214097ae90b62dcc59d5b098b027fb5c39055c74), [`127e5d6`](https://github.com/pyreon/pyreon/commit/127e5d65cd2a3cea8457a1bd6f397b75c0ad4597), [`50caf2d`](https://github.com/pyreon/pyreon/commit/50caf2d3f97fefa7afa6105e38c7f5940c427b5d), [`c7feb0b`](https://github.com/pyreon/pyreon/commit/c7feb0b726ea78ef7b6a4d3a17e8ae85df471a67), [`5a83e86`](https://github.com/pyreon/pyreon/commit/5a83e86c2c1848de9b318e2fd011963f2125cd4d), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`2e60aea`](https://github.com/pyreon/pyreon/commit/2e60aeab613711749750e7c27407dea22c382c53), [`09b8661`](https://github.com/pyreon/pyreon/commit/09b8661fd6df33d6314db04518ca524fba5d04dc), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`ffeea88`](https://github.com/pyreon/pyreon/commit/ffeea88b0ca39a8f0a1eb70051ba994ac15d8f9a), [`2cf6f2a`](https://github.com/pyreon/pyreon/commit/2cf6f2a15fe3d07ba78669b79f3a5385a60b6088), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`91d798e`](https://github.com/pyreon/pyreon/commit/91d798e7971c9e96c4c11070ea9843309fdee8ed), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`7ead5f8`](https://github.com/pyreon/pyreon/commit/7ead5f8c0b10e9301f66cc0dd6a6f8f1d3ea3bdb), [`dc580fc`](https://github.com/pyreon/pyreon/commit/dc580fc13327c7a1ca1f23dc0ee5c25921470d1e), [`552fd97`](https://github.com/pyreon/pyreon/commit/552fd97f949f73aaaa204f044acc4ce6b65c8844), [`b263f82`](https://github.com/pyreon/pyreon/commit/b263f82effa16d780f47f5d87f8d4a7a2f77602e), [`1339dbc`](https://github.com/pyreon/pyreon/commit/1339dbc85dc7e3fd87493932dde724cee59fbaac), [`92b8701`](https://github.com/pyreon/pyreon/commit/92b87011683004bcbb26641fd9a38dd0b0414a55), [`be6a2a4`](https://github.com/pyreon/pyreon/commit/be6a2a401520331b04f38c894f6ffafe5b454a35), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`c2503eb`](https://github.com/pyreon/pyreon/commit/c2503eba0b79f1b9460e125a582b4fee8ea5f188), [`c9043d8`](https://github.com/pyreon/pyreon/commit/c9043d82a4f2902c404e26e934ea5e2f68e97bfe)]:
  - @pyreon/runtime-dom@0.52.0
  - @pyreon/zero@0.52.0
  - @pyreon/core@0.52.0
  - @pyreon/router@0.52.0
  - @pyreon/reactivity@0.52.0
  - @pyreon/head@0.52.0

## 0.51.0

### Patch Changes

- `@pyreon/loom`: the phantom detector now recognizes the DefinitelyTyped (19ee507)
  pattern (a declared `@types/x` twin satisfies a type-only import of `x`,
  scoped names included), the lexical scanner requires the import KEYWORD to
  sit in code (a `from '…'` inside a string — rule messages, fix catalogs,
  generated examples — never scans as an import), subtrees with their own
  package.json are separate units, and a root `loom.ignore` (reason
  REQUIRED) downgrades findings to info with the reason attached — never a
  silent drop.

  The other packages: devDependency range alignment only (same-major sync
  surfaced by `loom scan`); no runtime change.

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
  - @pyreon/core@0.51.0
  - @pyreon/head@0.51.0
  - @pyreon/router@0.51.0
  - @pyreon/zero@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [[`83d1c0d`](https://github.com/pyreon/pyreon/commit/83d1c0d2a6b93285a441438c148a7d214a91c9d8), [`f3f5d3b`](https://github.com/pyreon/pyreon/commit/f3f5d3b70d2bd19b23b802ea21ad8ba9d5e416a7), [`659c30f`](https://github.com/pyreon/pyreon/commit/659c30f8f41514b47b4c83ce185de43f717fd2d7)]:
  - @pyreon/zero@0.50.0
  - @pyreon/core@0.50.0
  - @pyreon/runtime-dom@0.50.0
  - @pyreon/head@0.50.0
  - @pyreon/reactivity@0.50.0
  - @pyreon/router@0.50.0

## 0.49.0

### Patch Changes

- Updated dependencies [[`41049d8`](https://github.com/pyreon/pyreon/commit/41049d897a1804d92ac0f599a48493e9a7a0fa85), [`f5f94ef`](https://github.com/pyreon/pyreon/commit/f5f94ef21e58b2e0430cee67a509630936d7ee73), [`db6319e`](https://github.com/pyreon/pyreon/commit/db6319edb0fc993b6319ece9b8f258b9da5e7a4d), [`d935083`](https://github.com/pyreon/pyreon/commit/d935083033edd2c0e74c8fa71e46d9dfcdb661e7)]:
  - @pyreon/core@0.49.0
  - @pyreon/runtime-dom@0.49.0
  - @pyreon/head@0.49.0
  - @pyreon/router@0.49.0
  - @pyreon/zero@0.49.0
  - @pyreon/reactivity@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [[`0ba8da3`](https://github.com/pyreon/pyreon/commit/0ba8da3c22bdf722b5f6a6aea11ee7a9e53a2e7d), [`a333656`](https://github.com/pyreon/pyreon/commit/a333656ac79c7a43163b0a07f593aa71a59e124d), [`3f1120a`](https://github.com/pyreon/pyreon/commit/3f1120aaa5ee69b85f5de56681a655ba30bf0f67), [`5890567`](https://github.com/pyreon/pyreon/commit/5890567189a4a46e30387ae1f87811b8735cb768), [`9b5cb93`](https://github.com/pyreon/pyreon/commit/9b5cb9312fc46ddeaede34df600e63ef4ce16023), [`c3dab73`](https://github.com/pyreon/pyreon/commit/c3dab7368cb22ea2229b5d5a03e7f86b94098cd6), [`c1f398a`](https://github.com/pyreon/pyreon/commit/c1f398aff02411a49c922902be7721a253ba2443), [`068754c`](https://github.com/pyreon/pyreon/commit/068754caba2fbea93a794342f6d6ccdf87d047c1), [`1fa3347`](https://github.com/pyreon/pyreon/commit/1fa33473514e64ebc07e3e75ad818fe1a9f89245), [`98b3726`](https://github.com/pyreon/pyreon/commit/98b3726a9f86caf160de6ebc2c175e2bae2cbb77)]:
  - @pyreon/router@0.48.0
  - @pyreon/reactivity@0.48.0
  - @pyreon/runtime-dom@0.48.0
  - @pyreon/core@0.48.0
  - @pyreon/head@0.48.0
  - @pyreon/zero@0.48.0

## 0.47.0

### Patch Changes

- [#2333](https://github.com/pyreon/pyreon/pull/2333) [`30e0b0e`](https://github.com/pyreon/pyreon/commit/30e0b0e7bad325bd12cacb2331a93f1968657a57) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Update external runtime dependencies to latest (safe batch): @tiptap/\* 3.28.0, ws 8.21.1, shiki 4.3.1, @clack/prompts 1.7.0. No API changes. (vite stays held at 8.0.16 tree-wide — 8.1.x breaks the zero-content compiled-JSX test pipeline; see PR for the bisect.)

- Updated dependencies [[`9799d6b`](https://github.com/pyreon/pyreon/commit/9799d6bfa1c3f99fa38f4375eebd330c2df0a715), [`34d68e1`](https://github.com/pyreon/pyreon/commit/34d68e1e00088c589b8362468144951d648527f2)]:
  - @pyreon/core@0.47.0
  - @pyreon/runtime-dom@0.47.0
  - @pyreon/head@0.47.0
  - @pyreon/reactivity@0.47.0
  - @pyreon/router@0.47.0
  - @pyreon/zero@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [[`b55d3c4`](https://github.com/pyreon/pyreon/commit/b55d3c405195d64586a284cb7dc3c3b144a36a70), [`8f0912c`](https://github.com/pyreon/pyreon/commit/8f0912c3a36055aa625d582777850c0c3ecfbc04), [`f807c5e`](https://github.com/pyreon/pyreon/commit/f807c5e4e1f64da2a1786b1c3578861c77749d8d), [`cfb2862`](https://github.com/pyreon/pyreon/commit/cfb2862480f48fa3eeaf647e17e25c70e8bb5a3d), [`d9a8dd8`](https://github.com/pyreon/pyreon/commit/d9a8dd80627239d864ebd70de830b50d72eae4c9), [`bdea687`](https://github.com/pyreon/pyreon/commit/bdea687b11ce312ce5a9aaec3a96a44bb6c48d30), [`75a49be`](https://github.com/pyreon/pyreon/commit/75a49befac42202c8237911aa4b111efbbfb1a61), [`cc5250d`](https://github.com/pyreon/pyreon/commit/cc5250d4022638286a0bf89facffb5a585fe2a18), [`19c1ce1`](https://github.com/pyreon/pyreon/commit/19c1ce12a54305ac875d1b19682ecf084addc607), [`f67f3fe`](https://github.com/pyreon/pyreon/commit/f67f3fe451f0aeeb74a024501d30f593ce50b7ff), [`d93e7d3`](https://github.com/pyreon/pyreon/commit/d93e7d3f9a4d679b25a3fc646d99673c2fe276c5), [`c67cbb9`](https://github.com/pyreon/pyreon/commit/c67cbb9795c8f6cfed4669f34d7f726e26f0e10d), [`33d9b55`](https://github.com/pyreon/pyreon/commit/33d9b555bb501b4341c1c5cc92400b162323ced5), [`22d82cf`](https://github.com/pyreon/pyreon/commit/22d82cf46bad096765f5cb174d2bf3fdadb49902), [`853c9b6`](https://github.com/pyreon/pyreon/commit/853c9b615459fa891bb0876d0b2d05d478deb728), [`3124522`](https://github.com/pyreon/pyreon/commit/31245225c087922575846fa644f93523ff6e1435), [`6164409`](https://github.com/pyreon/pyreon/commit/6164409767c2b7a9668a004ab085406ae8e2178b)]:
  - @pyreon/head@0.46.0
  - @pyreon/zero@0.46.0
  - @pyreon/runtime-dom@0.46.0
  - @pyreon/router@0.46.0
  - @pyreon/reactivity@0.46.0
  - @pyreon/core@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [[`747cced`](https://github.com/pyreon/pyreon/commit/747cced0efd3611bcff4f0d8ec01417ed5f19e45), [`5cf5387`](https://github.com/pyreon/pyreon/commit/5cf5387fb214108c694e3678a76a113b4d198fa4)]:
  - @pyreon/runtime-dom@0.45.0
  - @pyreon/core@0.45.0
  - @pyreon/head@0.45.0
  - @pyreon/reactivity@0.45.0
  - @pyreon/router@0.45.0
  - @pyreon/zero@0.45.0

## 0.44.0

### Minor Changes

- [#2170](https://github.com/pyreon/pyreon/pull/2170) [`4bcb139`](https://github.com/pyreon/pyreon/commit/4bcb13922eb243920e64b4564ea4b5cfaec4991f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Callouts: support the `:::type[Title]` bracket form for titles, and catch the bare-text raw-leak footgun.

  `:::warning[Peer dependencies]` (the natural Starlight/Docusaurus convention) now lifts the bracketed label to the callout title — previously the label rendered as leading body text and the title was silently dropped. `:::type{title="…"}` still works and wins when both are present.

  `:::warning bare text` is NOT valid remark-directive syntax — the opener is rejected and the line ships to the page as literal `:::warning …` text. This shipped 73 times across the docs with zero diagnostics. The plugin now scans parsed paragraphs (skipping fenced code blocks) and warns with the exact fix. A docs-wide test gate locks it so it can't silently return.

### Patch Changes

- Updated dependencies [[`ae2472e`](https://github.com/pyreon/pyreon/commit/ae2472e4ecb31cd59bde23d1983afe7db1c62d99), [`28fbd77`](https://github.com/pyreon/pyreon/commit/28fbd7799f015503d45c8642d8822bff64e9e155), [`9ef1b14`](https://github.com/pyreon/pyreon/commit/9ef1b1422313b49a020b7deb1ffa0871a5cc012a), [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38), [`4add6bd`](https://github.com/pyreon/pyreon/commit/4add6bd17711a6eb9f0cc9375a3643289bf931c4), [`8413136`](https://github.com/pyreon/pyreon/commit/84131368d6f8790ba50e2af9d383ee289e4b1f5c), [`721618e`](https://github.com/pyreon/pyreon/commit/721618e97dacf995d8356dabea601ef4e98a4a12), [`4ad62b2`](https://github.com/pyreon/pyreon/commit/4ad62b25037776d6521501cadb8ac9fe33d75e38), [`d859370`](https://github.com/pyreon/pyreon/commit/d8593704b0941ef0e51a427147ebce2a385ecae3), [`550508c`](https://github.com/pyreon/pyreon/commit/550508ce30be3dbf1a93c9069b542e37237fca39)]:
  - @pyreon/runtime-dom@0.44.0
  - @pyreon/router@0.44.0
  - @pyreon/zero@0.44.0
  - @pyreon/reactivity@0.44.0
  - @pyreon/head@0.44.0
  - @pyreon/core@0.44.0

## 0.43.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.43.1
  - @pyreon/router@0.43.1

## 0.43.0

### Patch Changes

- Updated dependencies [[`cbefb07`](https://github.com/pyreon/pyreon/commit/cbefb0742e123484be6e158cfeb16c28d0d5deb9)]:
  - @pyreon/zero@0.43.0
  - @pyreon/core@0.43.0
  - @pyreon/head@0.43.0
  - @pyreon/reactivity@0.43.0
  - @pyreon/router@0.43.0
  - @pyreon/runtime-dom@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [[`39051db`](https://github.com/pyreon/pyreon/commit/39051dbcec2aa5f3aa9db79c5ac0a9f9197cc1e9)]:
  - @pyreon/runtime-dom@0.42.0
  - @pyreon/head@0.42.0
  - @pyreon/router@0.42.0
  - @pyreon/zero@0.42.0
  - @pyreon/core@0.42.0
  - @pyreon/reactivity@0.42.0

## 0.41.2

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.41.2
  - @pyreon/router@0.41.2

## 0.41.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.41.1
  - @pyreon/router@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies [[`850a76d`](https://github.com/pyreon/pyreon/commit/850a76d33296059ff9c0d03d12c8092208b3bf81), [`89457f6`](https://github.com/pyreon/pyreon/commit/89457f6a68984ca29158b8728f605b1f54f2f243)]:
  - @pyreon/zero@0.41.0
  - @pyreon/core@0.41.0
  - @pyreon/head@0.41.0
  - @pyreon/reactivity@0.41.0
  - @pyreon/router@0.41.0
  - @pyreon/runtime-dom@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [[`e6d3905`](https://github.com/pyreon/pyreon/commit/e6d390586944b903ee8d9c97a71cbaf26eca63d6), [`a5021f6`](https://github.com/pyreon/pyreon/commit/a5021f631729add83b2808a18288a2c48f81c233), [`ea835ad`](https://github.com/pyreon/pyreon/commit/ea835ad364e3dcf0de8337fceed382e9f6762285), [`4958096`](https://github.com/pyreon/pyreon/commit/4958096c01f4ed4f031cc65bf9ff7c26c93d3449), [`e859638`](https://github.com/pyreon/pyreon/commit/e859638a4c382051d5fa6f2605a8c383207f6e66), [`c184330`](https://github.com/pyreon/pyreon/commit/c184330594a7726c4f1f1095cc3a785cfe9ef3f7), [`d61d3d9`](https://github.com/pyreon/pyreon/commit/d61d3d9e3acb483b1b5fa8b79f23c03c309ab2c5), [`0ea9c60`](https://github.com/pyreon/pyreon/commit/0ea9c6006f19489eb42af9146b790ff826f2a0a3), [`0dc1f13`](https://github.com/pyreon/pyreon/commit/0dc1f1379434bbc855ee4e7a7a585759dfc2836e), [`8a7bff0`](https://github.com/pyreon/pyreon/commit/8a7bff0dda93f15afbee9a0d9ab040e2e8969ff0), [`85d4a91`](https://github.com/pyreon/pyreon/commit/85d4a91c5e015af7348ebdd312e0ba5523950a3d), [`ed364d2`](https://github.com/pyreon/pyreon/commit/ed364d2a34f4b74df94c02f3c2e630b96a4f2e7f), [`92f00c2`](https://github.com/pyreon/pyreon/commit/92f00c2912cdfdd1ea75013a137d227c1ba3c1fe)]:
  - @pyreon/runtime-dom@0.40.0
  - @pyreon/reactivity@0.40.0
  - @pyreon/router@0.40.0
  - @pyreon/zero@0.40.0
  - @pyreon/head@0.40.0
  - @pyreon/core@0.40.0

## 0.39.0

### Patch Changes

- [#1959](https://github.com/pyreon/pyreon/pull/1959) [`45791ad`](https://github.com/pyreon/pyreon/commit/45791ad573960d6d6741fbdc3621b24210b3fbd1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - chore(deps): update dependencies to latest across the workspace

  Bumps every workspace package's dependencies to their latest versions. Notable
  consumer-visible runtime bumps (all validated — typecheck + package tests +
  full lib build green):

  - `@pyreon/dnd`: `@atlaskit/pragmatic-drag-and-drop` 1→2, `-auto-scroll` 2→3,
    `-hitbox` 1→2 (major; 129 tests pass)
  - `@pyreon/zero-content`: `shiki` 1→4 (major; 732 tests pass)
  - `@pyreon/query` / `@pyreon/virtual`: `@tanstack/*` → 5.101.2 / virtual-core 3.17.3

  Dev-only / benchmark-competitor bumps (not shipped to consumers): `@casl/ability`
  6→7, `i18next` 24→26 (both benches re-run clean, correctness gates pass),
  `@types/node` 26, `@vitus-labs/tools-*`, `typescript` (real-bench aligned to 6).

  Coherence overrides added for version-coupled ecosystems (the codemirror family
  and vite/vitest must share one version): `@codemirror/state@6.6.0` and
  `vite@8.0.16` pinned; `@tanstack/query-core` override → 5.101.2. Held back:
  codemirror patch bumps in `@pyreon/code` (version-coupled with 18 transitive
  lang-\* packages), `sharp` peer range kept permissive (`^0.33 || ^0.34 || ^0.35`).

- [#2001](https://github.com/pyreon/pyreon/pull/2001) [`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf: kill the `__DEV__` const-alias dev gates — edge/workerd SSR bundles no longer ship dev counters + warnings

  A prod-bundle sweep across every published package (fundamentals + ui-system + core, probing minified NODE_ENV=production bundles for dev survivors) found one remaining instance class of the documented `__DEV__`-alias anti-pattern: `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'` in 6 files. The alias is non-constant under a bundler's define (the `typeof process` prefix stays dynamic on non-Node platforms, and const-aliases don't propagate anyway), so **edge/workerd SSR bundles — which minify these files — shipped every perf counter and dev warning**. `@pyreon/runtime-server` was the worst: 9 counters + the Suspense-timeout warning + the tag-name validator survived in production (−423 B gz / −8% after the fix).

  Fixed to the repo-standard bare inline `process.env.NODE_ENV !== 'production'` at every site in: `@pyreon/runtime-server` (14 sites), `@pyreon/server` `handler.ts`, `@pyreon/zero` `isr.ts` + `ssg-plugin.ts`, `@pyreon/vite-plugin`, `@pyreon/zero-content` `config.ts`. Zero behavior change in dev or Node prod (the gate evaluates identically at runtime); the win is bundle-level. Locked by a bisect-verified tree-shake test that bundles the real runtime-server entry for the browser platform (the edge-bundle simulation — `platform: 'node'` masks the bug because esbuild folds `typeof process` there) and asserts counters + dev-warning strings are absent in prod / present in dev. The runtime-server bundle budget is ratcheted down 6,144 → 5,248 B. Everything else in the sweep came back clean — the `[Pyreon]` strings surviving in fundamentals bundles are all legitimate `throw` error paths that must ship.

- Updated dependencies [[`e1e5278`](https://github.com/pyreon/pyreon/commit/e1e527837f0761d2ee4815c2960f63d1dc70f522), [`b15b4b5`](https://github.com/pyreon/pyreon/commit/b15b4b5b823c85babc07b9250bc4fa39a4b22d31), [`a0c82c3`](https://github.com/pyreon/pyreon/commit/a0c82c3270a8e89e69d88046b590f04588f6802f), [`6d358d4`](https://github.com/pyreon/pyreon/commit/6d358d4d97ff8185518f58ddebb52233281cb83d), [`16f2ad1`](https://github.com/pyreon/pyreon/commit/16f2ad130f7ba1fd0e821bf28bc59fe49787790b), [`9562f24`](https://github.com/pyreon/pyreon/commit/9562f2489e1d7176dd41b1ec52fe0fb39568b100), [`fa95aba`](https://github.com/pyreon/pyreon/commit/fa95aba3aebc24d0178093cd89870b8807beca72), [`794fb27`](https://github.com/pyreon/pyreon/commit/794fb27e6fa67e71608b603cd627cf4eff61a102), [`f7083e5`](https://github.com/pyreon/pyreon/commit/f7083e5a56768fb67e097ec9bc6ee6d1bc6e0d09), [`c82687c`](https://github.com/pyreon/pyreon/commit/c82687c07a2b2ba976787dea74bc891f72a1165a), [`8a1feb0`](https://github.com/pyreon/pyreon/commit/8a1feb07faca643488c98e89db7bfc08d6867a31), [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e), [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187), [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187), [`31cfc98`](https://github.com/pyreon/pyreon/commit/31cfc984138936feb5c51a2256cff7583e855187), [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef), [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef), [`74bbc94`](https://github.com/pyreon/pyreon/commit/74bbc9423245e0596872c9a7fb230bacdc411cca), [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef), [`08c022e`](https://github.com/pyreon/pyreon/commit/08c022e2d598ebf70f5b71bfc0a5b274e61991ef), [`8e8a0de`](https://github.com/pyreon/pyreon/commit/8e8a0de48a1c4aba4e09fc8e72fb72bc0c1ec68e)]:
  - @pyreon/zero@0.39.0
  - @pyreon/runtime-dom@0.39.0
  - @pyreon/reactivity@0.39.0
  - @pyreon/router@0.39.0
  - @pyreon/head@0.39.0
  - @pyreon/core@0.39.0

## 0.38.0

### Patch Changes

- [#1903](https://github.com/pyreon/pyreon/pull/1903) [`6108d39`](https://github.com/pyreon/pyreon/commit/6108d39945f08bec26c6af9be097faca33e23748) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Example>` now lazy-mounts: each example's chunk is dynamically imported and
  mounted only when its wrapper nears the viewport (IntersectionObserver, 400px
  rootMargin), instead of eagerly on hydration. A page with many `<Example>`s
  (the docs examples gallery has 40+) previously fired every chunk load + mount
  on load, streaming content in progressively and pushing LCP out; now
  above-the-fold examples load immediately and the rest load just before they
  scroll into view (no perceptible delay). Falls back to eager loading when
  `IntersectionObserver` is unavailable. The loading-skeleton placeholder is now
  `aria-hidden` (it was a roleless `<div>` with `aria-label`, a prohibited-ARIA
  attribute that — with many skeletons coexisting below the fold under
  lazy-mount — would also have spammed screen readers with repeated "Loading
  example" announcements).
- Updated dependencies [[`8ca64d4`](https://github.com/pyreon/pyreon/commit/8ca64d4863bfc4c01f98880e9949307fa9f354d3), [`d59f8ac`](https://github.com/pyreon/pyreon/commit/d59f8acacc0fe1dcd3abad932b0a6fbddc78a85c), [`cfa422f`](https://github.com/pyreon/pyreon/commit/cfa422fdb6985e50c74e06cf0f4c1318213d6303), [`0376a3d`](https://github.com/pyreon/pyreon/commit/0376a3ddc75dd1fbee582e7cabe98beb01d60073), [`6ee46e7`](https://github.com/pyreon/pyreon/commit/6ee46e7dca1cb01aacaa7c61ef5dbbcf12b30668), [`442cc26`](https://github.com/pyreon/pyreon/commit/442cc26728fe5704a8bc9d8782f419d7a36a683a), [`8a221af`](https://github.com/pyreon/pyreon/commit/8a221af967dec5a2b28467423db2266456225b92), [`bb3adfe`](https://github.com/pyreon/pyreon/commit/bb3adfee32bfb53161b1401fcab51b42268ae107)]:
  - @pyreon/head@0.38.0
  - @pyreon/zero@0.38.0
  - @pyreon/reactivity@0.38.0
  - @pyreon/runtime-dom@0.38.0
  - @pyreon/core@0.38.0
  - @pyreon/router@0.38.0

## 0.37.1

### Patch Changes

- Updated dependencies []:
  - @pyreon/head@0.37.1
  - @pyreon/router@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [[`7ee9e76`](https://github.com/pyreon/pyreon/commit/7ee9e760a024cc650b5187da7818b0da71698360), [`7a4e9c1`](https://github.com/pyreon/pyreon/commit/7a4e9c133cab77e96c455cefda801623dafef525)]:
  - @pyreon/zero@0.37.0
  - @pyreon/core@0.37.0
  - @pyreon/head@0.37.0
  - @pyreon/reactivity@0.37.0
  - @pyreon/router@0.37.0
  - @pyreon/runtime-dom@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies:
  - @pyreon/runtime-dom@0.36.0
  - @pyreon/zero@0.36.0
  - @pyreon/core@0.36.0
  - @pyreon/head@0.36.0
  - @pyreon/reactivity@0.36.0
  - @pyreon/router@0.36.0

## 0.35.0

### Patch Changes

- [#1840](https://github.com/pyreon/pyreon/pull/1840) [`384aeea`](https://github.com/pyreon/pyreon/commit/384aeea4d6fd052a9c18103e8fb116e6e3a211ec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero-content): `<CodeBlock>` no longer crashes on a fresh client mount (broken docs code samples)

  Navigating into the docs (e.g. clicking "Docs" from the landing page) threw
  `[Pyreon] <CodeBlock> threw during setup: HierarchyRequestError: Failed to
  execute 'insertBefore' …` — once per code block — leaving the code samples
  rendered broken on first navigation.

  Root cause: `<CodeBlock>` conditionally rendered its filename header and
  line-number gutter (`{filename && <div…>}`). The compiler lowers a conditional
  wrapper child to a `_mountSlot` placeholder, and the static-element refs for the
  later siblings (`code-block__body` / `code-block__pre`) are computed by
  `.firstElementChild.nextElementSibling` walks emitted AFTER those slots. On a
  fresh client mount (the SPA-navigation path) an empty slot removes its `<!>`
  placeholder, the walk lands on the wrong node, and the copy-button slot's parent
  ends up a Comment node → `insertBefore` throws.

  Fix (backend-agnostic, single-`_tpl` preserving): the header + gutter wrappers
  are now ALWAYS rendered (a static, prop-derived `--empty` modifier class hides
  them when they have no content), so no `_mountSlot` precedes a ref'd element and
  the refs stay valid. The line-number gutter is rendered via
  `dangerouslySetInnerHTML` (mirroring how the Shiki output reaches
  `code-block__pre`) so it stays a static template element AND renders the numbers
  as real spans — a bare `{gutter}` array child was being baked to `textContent`
  (stringifying the span VNodes to `[object Object]`), and a `<For>` would have
  de-optimised every code block off the single-cloneNode fast path.

  The empty-state is a static class rather than a dynamic `hidden` attribute: the
  compiled template path emits a raw `el.setAttribute("hidden", value)` with no
  boolean-attr guard, so `hidden={false}` would set `hidden="false"` (attribute
  present → still hidden). `filename` / `showLineNumbers` are fixed per instance,
  so a className is both correct and sufficient.

  Bisect-verified end-to-end: reverting to the conditional header reproduces the
  `<CodeBlock> threw during setup` crash on a real-Chromium landing→docs
  navigation; the fix renders zero setup errors. New regression coverage: a docs
  e2e spec (`e2e/docs.spec.ts`) asserting no setup crash + code blocks render on
  the landing→docs path, plus zero-content unit specs for the always-rendered
  `--empty` header/gutter contract.

- Updated dependencies [[`8a1345d`](https://github.com/pyreon/pyreon/commit/8a1345d9b14f56130f38823b58745207c7bdf7ef), [`62f1191`](https://github.com/pyreon/pyreon/commit/62f119168078711ad4056c576805c71cff127c12), [`06971cc`](https://github.com/pyreon/pyreon/commit/06971cc33850a70dbf5ab335e491a535823dd576), [`1f29c4b`](https://github.com/pyreon/pyreon/commit/1f29c4b9791e6ad96901ca0e2b90e5335b803895), [`9967eb8`](https://github.com/pyreon/pyreon/commit/9967eb8f3396c6b1caf818f590e1ef9fe42d7387), [`2042ae5`](https://github.com/pyreon/pyreon/commit/2042ae59d1e3347db146ee7bbdf1b2229eabb812), [`02b77ae`](https://github.com/pyreon/pyreon/commit/02b77aed6b4383554b3458e408b462098fc3e708), [`35d440a`](https://github.com/pyreon/pyreon/commit/35d440a44d92ac913cf19f3f8e21b4603458a165), [`b96f66e`](https://github.com/pyreon/pyreon/commit/b96f66e8ed85a14353b7e203a6e4ae5f438f977e), [`af85ce3`](https://github.com/pyreon/pyreon/commit/af85ce3dfc590db06838834c32d88f434e7f2769), [`1c98f38`](https://github.com/pyreon/pyreon/commit/1c98f3863ccd2fd16a4ad6e20e82fb778725bca0)]:
  - @pyreon/runtime-dom@0.35.0
  - @pyreon/zero@0.35.0
  - @pyreon/router@0.35.0
  - @pyreon/core@0.35.0
  - @pyreon/head@0.35.0
  - @pyreon/reactivity@0.35.0

## 0.34.0

### Minor Changes

- [#1585](https://github.com/pyreon/pyreon/pull/1585) [`dcf3f96`](https://github.com/pyreon/pyreon/commit/dcf3f968daf7335db5b893d1672f458901516d5b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Search now shows an empty state when a query finds nothing.

  Previously a no-match query rendered an empty list (the overlay just looked
  blank). `<Search>` now renders a `.pyreon-search__empty` message — defaulting to
  `No results for "<query>"`, customizable via the new `noResultsText?: (query) => string`
  prop. `useSearch` exposes a `status` signal (`idle` | `searching` | `ready`); the
  empty state shows ONLY after a search actually completes (`ready`), so it never
  flashes during the debounce / index-load window for a query that will match.

### Patch Changes

- [#1621](https://github.com/pyreon/pyreon/pull/1621) [`c2429aa`](https://github.com/pyreon/pyreon/commit/c2429aa7563cee55ad1f9fc3ea9e629849886bc2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix the search-index emission during `@pyreon/zero`'s inner SSG server build.
  That inner build is also `command: 'build'`, so it slipped past the dev-mode
  gate and re-emitted the index — and because it sets `build.outDir` to an
  absolute path, `path.join(root, build.outDir)` concatenated it onto `root`,
  writing the index to a doubled `<root>/<root>/dist/.zero-ssg-server/…` path.
  The `closeBundle` hook now skips when `PYREON_ZERO_SSG_INNER_BUILD` is set (the
  outer client build already owns the index) and uses `path.resolve` so an
  absolute `build.outDir` can never double.
- Updated dependencies [[`c0814b7`](https://github.com/pyreon/pyreon/commit/c0814b7881b01b7bfed19dffd7f48a3269c14199), [`66d44c5`](https://github.com/pyreon/pyreon/commit/66d44c58920bf81848e9ba858c413a88727a3c65)]:
  - @pyreon/runtime-dom@0.34.0
  - @pyreon/reactivity@0.34.0
  - @pyreon/head@0.34.0
  - @pyreon/core@0.34.0
  - @pyreon/router@0.34.0
  - @pyreon/zero@0.34.0

## 0.33.0

### Minor Changes

- [#1575](https://github.com/pyreon/pyreon/pull/1575) [`b8bc8ff`](https://github.com/pyreon/pyreon/commit/b8bc8ffe75a64d5654db2aac72d93e1216f7cc16) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Search results now deep-link to the heading that best matches the query.

  Each page's heading anchors (slug + lowercased text) are stored alongside its
  search document, and the runtime picks the heading containing the most of the
  query's matched terms — so a hit jumps to the exact section (`/docs/router#keyed-lists`)
  instead of the page top. Falls back to the page URL when the match is in the
  body or page title (no heading contains a matched term).

  This delivers section-precision navigation without one search document per
  section, which ~4×'s the index and would hit the 1 MB build-error budget at
  ~130 pages. The page stays the single searchable unit; the docs index grows
  modestly (~210 KB → ~350 KB at 96 pages) with headroom to ~270 pages.

- [#1568](https://github.com/pyreon/pyreon/pull/1568) [`98e850e`](https://github.com/pyreon/pyreon/commit/98e850e03911f02b325e972e76232912a1da967d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero-content): synonym/jargon-aware search

  Docs search now expands framework-vocabulary synonyms at query time, so a
  search for "reactive" finds the **signal** docs, "hydration" finds
  "hydrate", "routing" finds the **navigation** pages, "attributes" finds
  **props**, and so on. Plain keyword search — what VitePress and most docs
  sites ship — returns nothing for these vocabulary mismatches, which is the
  single biggest real-world relevance gap in docs search.

  Implemented as a conservative, curated `searchOptions.processTerm` (11
  high-confidence equivalence groups) — expansion happens at SEARCH time only,
  so the prebuilt `search-index-*.json` is unchanged (`MiniSearch.loadJSON`
  stays happy) and the index stays small. Non-jargon queries are untouched, so
  precision holds (a search for "tooltip" still returns only the tooltip page).

### Patch Changes

- Updated dependencies []:
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/zero@0.33.0

## 0.32.0

### Minor Changes

- [#1410](https://github.com/pyreon/pyreon/pull/1410) [`0395786`](https://github.com/pyreon/pyreon/commit/03957866e88e933704987cfae68f99b014b411d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-H — markdown authoring features (audit M1+M2+M3+M4+M5+M12+M16)

  Seven independent fixes, one PR:

  - **M1**: line highlighting via `\`\`\`ts {1,3-5}`meta token. Compiles to`<CodeBlock highlightLines={[1,3,4,5]}>`which lands on a`data-pyreon-highlight-lines` attribute consumers style via CSS.
  - **M2**: line numbers via `\`\`\`ts showLineNumbers` meta. The
    CodeBlock component renders a gutter span per line so CSS counters
    stay structural without re-flowing Shiki HTML.
  - **M3**: copy button on code blocks (default on, opts out via
    `noCopy`). Reads `props.source` at click time. `filename="..."`
    meta token renders a header above the block.
  - **M4**: diff syntax — Shiki already ships the `diff` grammar; the
    lang prop now flows through consistently for CSS styling.
  - **M5**: footnote support — emits `footnoteReference` as
    `<sup class="footnote-ref"><a>` and `footnoteDefinition` as
    `<li class="footnote-definition">`.
  - **M12**: data-lang consistency. Both highlighted AND plain code
    blocks now ship through `<CodeBlock>`, so authoring features
    (filename header, copy button, line numbers) stay consistent
    regardless of Shiki being enabled.
  - **M16**: visible warning on unhandled mdast nodes. Pre-fix the
    emitter silently emitted a JSX comment that vanished in production
    (JSX comments tree-shake). The fallback now fires
    `onUnhandledNode` which surfaces through `this.warn(...)` AND
    emits a grep-able string comment in the rendered output.

  30 new specs cover the seven contracts; bisect-verified across M1
  (drop highlightLines prop emission) and M16 (drop the
  onUnhandledNode invocation).

- [#1411](https://github.com/pyreon/pyreon/pull/1411) [`a5bfd6e`](https://github.com/pyreon/pyreon/commit/a5bfd6e57a833c5c51f643e704a4b7a89a961fb4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-I — sidebar / router widgets (audit H11+H13+M9+M10+M11)

  Five independent fixes:

  - **H11**: `defineSidebar({ groups })` config-driven mode. Pin navigation
    structure in TypeScript instead of relying on frontmatter
    `sidebar.order` / `sidebar.group`. `<Sidebar config={...}>` skips
    the auto-sort pass and preserves authored order.

  - **H13**: `<Toc>` smooth-scroll on click. Intercepts the link click,
    animates `window.scrollTo({ behavior: 'smooth' })`, and updates the
    URL hash without the native jump. `scrollOffset` accommodates
    sticky headers; `smoothScroll: false` opts out.

  - **M9**: `<PrevNext>` page navigation footer. Pure resolver
    (`resolvePrevNext`) + a rendered component that reads
    `currentPath`. Renders `nothing` when current entry isn't in the
    list; omits the prev/next link at list boundaries.

  - **M10**: `<Breadcrumbs>` path crumb trail. Auto-derives labels from
    URL segments (`getting-started` → `Getting Started`). Optional
    `entries` lookup mode uses explicit `SidebarEntry` titles when a
    URL matches.

  - **M11**: `resolvePageLayout` — frontmatter-driven per-page layout
    override. Falls back to the default layout with a `fellBack: true`
    flag when the named layout isn't in the registry, so callers can
    surface a console warning.

  29 new specs cover the five contracts; H11 + M11 bisect-verified.

- [#1412](https://github.com/pyreon/pyreon/pull/1412) [`3b29192`](https://github.com/pyreon/pyreon/commit/3b29192b47d5da3724fa6d2d7cb7ce1e5da63cfe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-J — collection features (audit M13+M14+M15+H10+H3+L7)

  Six independent fixes:

  - **M13**: `getCollection({ includeDrafts })` filters out entries
    whose frontmatter has `draft: true`. Defaults to off in production,
    on in dev so authors can preview WIP. Also accepts a `filter`
    predicate for tag-based listings, date-range filters, etc.

  - **M14**: `reference(collection, slug)` typed helper + runtime
    resolvers (`resolveReference` / `resolveReferences`). Lets schemas
    store typed cross-collection pointers — frontmatter holds plain
    JSON, lookup happens on demand.

  - **M15**: schema-shape convention for `draft` / `publishDate` /
    `updatedDate` documented; the runtime honors `draft` via M13.

  - **H10**: longest-prefix collection lookup. Nested collection paths
    (`src/content/docs` AND `src/content/docs/api`) now route each
    file to the deeper collection regardless of config declaration
    order. Pre-fix iteration-order-dependent.

  - **H3**: h1-h6 heading capture (was h2-h3 only). Configurable via
    the new `headingsMinLevel` / `headingsMaxLevel` emit options.

  - **L7**: heading slug dedup. Two `<h2>Examples</h2>` sections get
    unique anchor ids (`examples` + `examples-2`); both the rendered
    id AND the captured `slug` field carry the deduped value so
    deep-links resolve correctly.

  24 new specs cover the six contracts; H10 + L7 bisect-verified.

- [#1413](https://github.com/pyreon/pyreon/pull/1413) [`d2689e8`](https://github.com/pyreon/pyreon/commit/d2689e830328e2e27ddc03217cf0c17ce0628ad5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-K — extended built-in components (audit H2 + H14)

  Ships the six previously-claimed-but-missing built-in components so
  the markdown pipeline auto-imports them without per-file `import`
  statements:

  - **`<Playground>`** — minimal sandboxed editor + iframe preview.
    Supports HTML / CSS / JS sources, signal-driven srcdoc rebuild,
    configurable height. Uses a fresh `<iframe sandbox="allow-scripts">`
    (no `allow-same-origin`) so user code can't reach the host page.

  - **`<PackageBadge>`** — npm package install card. Renders name,
    version, optional description, and per-manager install commands
    (bun/npm/pnpm/yarn/deno). `renderInstallRows` is exported as a
    pure helper.

  - **`<Tabs>`** — generic tab strip. Supports two render shapes
    (labels + children OR `items: [{label, content}]`). Reactive
    active-tab signal; arrow-keyboard navigation via natural focus.

  - **`<APICard>`** — API signature card. Heading + signature + summary

    - optional stability badge + `since` version + deep-link anchor.
      `deriveApiId` exported as a pure helper.

  - **`<PropTable>`** — props reference table. One row per
    `{ name, type, default, required, description }`. Configurable
    column labels.

  - **`<CompatMatrix>`** — feature/platform compatibility matrix.
    Maps features (rows) to platforms (columns) with normalized status
    cells: `true` → ✓, `false` → ✗, `'partial'` → 🚧, `'planned'` → ⏳,
    custom strings pass through. `renderCompatCell` exported.

  All six added to `BUILT_IN_COMPONENTS` (now 9 entries, alphabetically
  sorted). Scanner / validator tests updated to lock in the canonical
  list.

  32 new specs cover the six components; H2 bisect-verified by dropping
  the new entries from the catalogue.

- [#1414](https://github.com/pyreon/pyreon/pull/1414) [`49acbbb`](https://github.com/pyreon/pyreon/commit/49acbbb40e95d93702b69725f1bfce10e0c9f6a1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-L — SEO + build outputs (audit M19)

  Three pure builders + a plugin auto-emit hook:

  - **`generateSitemap({ baseUrl, pages })`** — sitemap.xml per
    sitemap.org spec. Supports `lastmod`, `changefreq`, and clamped
    `priority` fields. XML-escapes URLs so user-content `?a=1&b=2`
    paths survive.

  - **`generateRssFeed({ title, baseUrl, items })`** — RSS 2.0 with
    ISO-8601 → RFC-822 date conversion (`toRfc822` exported). Supports
    per-item `pubDate`, `author`, `categories`, custom `guid`, and
    channel-level `language` / `lastBuildDate`.

  - **`generateLlmsTxt({ title, baseUrl, sections })`** — llmstxt.org
    index format. Markdown-shaped page list per section with optional
    blockquote site description.

  - **Plugin auto-emit** via `content({ seo: { baseUrl, sitemap, rss,
    llms } })`. `closeBundle` walks the accumulated collection
    entries and writes `dist/sitemap.xml`, `dist/rss.xml`, and
    `dist/llms.txt` per opt-in flags. Per-collection URL overrides
    (`collectionUrls: { blog: '/news' }`) and skip-collection
    (`collectionUrls: { drafts: null }`) supported.

  27 new specs cover the three builders + the plugin hook;
  bisect-verified by short-circuiting the sitemap emission branch.

- [#1415](https://github.com/pyreon/pyreon/pull/1415) [`3576862`](https://github.com/pyreon/pyreon/commit/3576862b59d9d91fe96736e59d91a0c7ca713a19) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-M — math + mermaid + details directives (audit M6+M7+M8)

  Three new `:::` block directives recognised by the markdown pipeline,
  each emitting a JSX element the consumer can render:

  - **M6** — `:::math` block for LaTeX. Body extracted verbatim from
    the raw source (curly braces / backslashes / `^` survive remark-
    parse's markdown inline transformations). `:::math inline` renders
    in display:inline mode. Emits `<Math>` which dynamically imports
    KaTeX on the client; SSR + no-KaTeX builds render a `<code>`
    fallback so the LaTeX source is always surfaced.

  - **M7** — `:::mermaid` block for diagrams. Emits `<Mermaid>` which
    dynamically imports mermaid on the client; SSR + no-mermaid builds
    render a `<pre><code>` fallback.

  - **M8** — `:::details[Label]` block for collapsible disclosure.
    Emits `<Details>` which renders native `<details>` + `<summary>`.
    No peer deps required.

  All three components added to `BUILT_IN_COMPONENTS` (Details / Math /
  Mermaid). Both KaTeX and mermaid are optional peer dependencies —
  consumers install them only if they want client-side rendering.

  10 new specs cover the three directives + components; M6 bisect-
  verified by short-circuiting the `math` case in the remark plugin.

- [#1398](https://github.com/pyreon/pyreon/pull/1398) [`d5630f0`](https://github.com/pyreon/pyreon/commit/d5630f0d8631d0f3e20ec11dcd4a70e4bd41cbf8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - fix(zero-content): re-export built-in MDX components from virtual:zero-content/components

  The markdown compiler emits `<CodeBlock>` for highlighted fenced code blocks and `<Callout>` for `::: tip` admonitions, then auto-emits `import { CodeBlock } from 'virtual:zero-content/components'` at the top of the compiled `.tsx`. The virtual module however only re-exported user-scanned components from `src/mdx/` — never the built-ins themselves — so every page with a code block or callout crashed the build with `MISSING_EXPORT "CodeBlock" is not exported by "virtual:zero-content/components"`.

  The virtual module now ALWAYS re-exports `Callout`, `CodeGroup`, `CodeBlock` from `@pyreon/zero-content`. User-scanned components with the same name take precedence (the documented escape hatch for projects shipping a custom `Callout.tsx` etc.).

  Also fixed `emit-jsx.ts`: the `emitCode` highlighter path now calls `opts.mdxComponentRef?.('CodeBlock')` so `compileMarkdown` actually includes `CodeBlock` in the auto-import statement at the top of the emitted `.tsx`. Without the ref call, `CodeBlock` was referenced as a free identifier in the compiled output and threw `ReferenceError: CodeBlock is not defined` at SSG render time. Both halves of the bug — emit-side ref tracking + virtual-module re-export — needed fixing.

  End-to-end consequence: `mode: 'ssg'` apps that use `@pyreon/zero-content` now ship FULL article body HTML in their prerendered `dist/<route>/index.html` (verified by docs-zero migration: 92/92 pages prerender with complete content, headings, code blocks). Pre-fix the body was empty until client-side hydration filled it in — bad for SEO, first paint, and no-JS users.

- [#1375](https://github.com/pyreon/pyreon/pull/1375) [`46e192d`](https://github.com/pyreon/pyreon/commit/46e192d8fc82e4c7220f1144cb575b706c7eac45) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 4: content collections + zod schema validation + runtime queries + `.pyreon/content-types.d.ts` type emission + `virtual:zero-content/collections` runtime module.

  The fourth piece of the markdown-driven Pyreon docs story — adds Astro-style typed queries on top of the markdown→Pyreon JSX pipeline.

  Layers shipped:

  - **`getCollection<K>(name)` / `getEntry<K, S>(...)` / `getEntries<K>(...)`** runtime queries (`src/runtime.ts`). Read from the plugin-emitted virtual collections registry. Typed via the augmented `CollectionSchemas` interface; ergonomic loose fallback when augmentation isn't present.
  - **`content.config.ts` loader** (`src/config-loader.ts`). Discovery walks for `content.config.{ts,mts,js,mjs}` under the Vite root; loads via `ssrLoadModule` for `.ts`, dynamic `import()` for `.js` / `.mjs`. Structural shape validation surfaces missing collections / unknown `type` / missing schema as clear build errors with file labels.
  - **Standard Schema frontmatter validation** (`src/schema-validate.ts`). Duck-typed `~standard.validate` interface — works with zod, valibot, arktype, typia, or any spec-compliant validator. Issues are formatted as multi-line `path: message` lines and surface via the plugin's `this.error()` with the file shortname.
  - **Type emission** (`src/type-emit/content-types.ts`). Writes `<root>/.pyreon/content-types.d.ts` declaring an augmentation of `CollectionSchemas` with `StandardSchemaV1.InferOutput<typeof ContentConfig.default.collections[K]["schema"]>` — typed `entry.data` flows from the user's zod schema through TypeScript inference.
  - **`virtual:zero-content/collections` virtual module** (`src/virtual-collections.ts`). Renders one `import.meta.glob` per collection + a `_setRegistry({...})` call that hands the runtime its registry on module evaluation. Slug derivation matches `deriveSlug` (strips ext + `/index`).
  - **Plugin integration** (`src/plugin.ts`). New hooks: `configResolved` (fast-load `.js`/`.mjs` config + emit types); `configureServer` (load `.ts` via Vite's ssrLoadModule); `buildStart` (build-only fallback); `resolveId` + `load` (serve `virtual:zero-content/collections`); `transform` (apply collection schema to frontmatter); `handleHotUpdate` (invalidate collections module on `content.config` change + reload + re-emit types).
  - **`@pyreon/zero-content/schema` subpath** — re-exports `StandardSchemaV1.InferOutput` for the generated `.pyreon/content-types.d.ts` to consume.

  72 new specs across 4 test files: `runtime.test.ts` (16), `config-loader.test.ts` (16), `schema-validate.test.ts` (18), `virtual-collections.test.ts` (12), plus integration tests in `plugin-collections.test.ts` (10).

  333/333 specs passing. 11/11 validate-fast gates. typecheck + lint clean.

  Coverage: statements 98.37%, branches 93.14%, functions 97.67%, lines 99.5%. Branches at 93.14% (under the 95% floor); `BELOW_FLOOR_EXEMPTIONS` entry in `scripts/check-coverage.ts` documents the residual gap as plugin lifecycle error paths (configureServer/buildStart synthetic loader failures, HMR reload-error arms) + runtime overload-alternative arms. PR 5-7 will lift this as the docs-pyreon spike (PR 7) exercises more integration paths end-to-end.

- [#1397](https://github.com/pyreon/pyreon/pull/1397) [`6cdae79`](https://github.com/pyreon/pyreon/commit/6cdae79903cd00c96410dcc6bad39669d9b8898b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero-content): accept custom Shiki theme objects (not just bundled names)

  `HighlighterOptions.themes` now accepts `ShikiTheme = string | Record<string, unknown>` — either Shiki's bundled theme names (`'github-dark'`) OR a custom `ThemeRegistrationAny` object. Custom themes get their `.name` property extracted automatically for the per-code-block `codeToHtml` call that references them.

  Enables the docs-zero migration to ship the brand-handoff `pyreon-syntax` themes (verbatim port from VitePress's `markdown.theme: { light, dark }` config) without forking the highlighter.

- [#1552](https://github.com/pyreon/pyreon/pull/1552) [`8911a5f`](https://github.com/pyreon/pyreon/commit/8911a5f7c0b853420db994be8e5c8185edd957bb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - First public release. `@pyreon/zero-content` is the content layer for markdown-driven Pyreon sites: compile-time `.md` → Pyreon JSX through a remark pipeline (Shiki dual-theme highlighting, callout/code-group containers, heading anchors), typed collections with zod schemas (`getCollection`/`getEntry` with emitted ambient types), MDX components scanned from `src/mdx/`, and the `<Example>` primitive — real `.tsx` files mounted inline with optional cross-mount signal-bridging via `share`. Tightly coupled to `@pyreon/zero` by design (the integration IS the value). Powers the production Pyreon docs site. The 20 pending feature changesets accumulated while private all ship in this first publish.

- [#1374](https://github.com/pyreon/pyreon/pull/1374) [`4ba7bd0`](https://github.com/pyreon/pyreon/commit/4ba7bd08fefc98abd1bc2651bb068d660a13d12e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 3: MDX (JSX-in-markdown) + `src/mdx/` convention scanner + `virtual:zero-content/components` virtual module + build-time component-reference validation.

  The third piece of the markdown-driven Pyreon docs story — completes the user-facing contract of "drop a `.tsx` in `src/mdx/`, use it in any `.md` by name".

  - **MDX integration** — `remark-mdx` plugged into the unified pipeline. The full MDX grammar works in any `.md` / `.mdx` file: JSX elements (flow + inline), `{expression}` blocks, fragments, spread attributes, expression attributes, boolean attributes, self-closing components. The pipeline gracefully composes with `remark-directive` so `:::tip` syntax keeps working alongside `<Callout>` JSX.
  - **`src/mdx/**/\*.{ts,tsx,js,jsx}` convention scanner** (`mdx-scan/scanner.ts`) discovers PascalCase exports recursively, excludes `\_`-prefixed files (escape hatch for `defineComponents` bundles), supports the full export-form matrix (`const`/`let`/`var`/`function`/`class`/anonymous default with PascalCase basename/named `export { X }`/`export { X as Y }`/`export { X as default }`), and detects name collisions across the whole tree.
  - **`virtual:zero-content/components` Vite virtual module** (in the plugin's `resolveId`/`load` hooks). Re-exports every scanned component (both default and named exports normalised). Duplicate-name collisions emit `this.warn()` so users see ALL collisions, not just the first.
  - **Per-`.md` ESM hoisting** — `import X from './path'` statements at the top of a markdown file flow through `mdxjsEsm` → hoisted to the compiled `.tsx` module head. Useful for one-off components that don't fit `src/mdx/`.
  - **Auto-import** — every uppercase JSX tag referenced in a markdown body produces one `import { Name1, Name2 } from "virtual:zero-content/components"` line at the top of the compiled `.tsx`. Names already brought in via hoisted ESM are suppressed (no double-import).
  - **Build-time component-reference validation** with Levenshtein "did you mean?" suggestions. `<Calout type="tip">` → `[@pyreon/zero-content] src/content/x.md: 1 unknown component reference(s).\n  - Unknown component <Calout />. Did you mean <Callout />?` — surfaced via the plugin's `this.error()`. Distance threshold 3; case-insensitive matching.
  - **HMR for `src/mdx/`** — the plugin's `handleHotUpdate` watches the scan directory; any change invalidates the cached `virtual:zero-content/components` module via `moduleGraph.invalidateModule`. Vite's graph propagation then re-renders every dependent `.md` page without a full reload.

  Pipeline: `parse → frontmatter → gfm → directive → callout → codegroup → mdx → emit-jsx (with Shiki + mdx hoist callbacks)`.

  100 new specs across `mdx.test.ts` (23), `scanner.test.ts` (35), `validate.test.ts` (24), `plugin-mdx.test.ts` (10), plus a few in `parse.test.ts`. 261/261 specs passing. Bisect-verified: removing `remark-mdx` from the pipeline fails 10/23 MDX specs with `expected '…' to contain '<Callout type=…>'`.

  11/11 validate-fast gates pass. Coverage: statements 98.59%, branches 95.00%, functions 98.95%, lines 100%.

- [#1378](https://github.com/pyreon/pyreon/pull/1378) [`452904a`](https://github.com/pyreon/pyreon/commit/452904aa135159dd2f58383fe8d967eda21202b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 9: JSX handoff fix (closes PR 7 spike finding) + polish.

  PR 7's docs-pyreon migration spike surfaced that `.md` → emitted JSX wasn't being further compiled to JS by downstream tooling — the file's `.md` extension prevented Rolldown from enabling JSX parsing. The result was a hard build failure on every consumer of `@pyreon/zero-content` that emitted any structural JSX.

  Changes:

  - **JSX → JS compilation in the plugin's `transform`** (`src/plugin.ts`). After `compileMarkdown` emits Pyreon JSX, the plugin runs an esbuild pass converting it to plain `h(...)` / `Fragment` calls with an automatic `import { h, Fragment } from '@pyreon/core'` banner. Downstream tooling sees plain JS; the `.md` extension is no longer a parsing constraint. The Pyreon `h` shape matches React's `createElement` signature, so the esbuild-emitted output works unmodified at runtime.
  - **`compileJsx?: boolean`** plugin option (default `true`). Tests assert on the raw emit-jsx output via `compileJsx: false`; production builds always want the compiled form (default).
  - **`as const` stripped** from the virtual components module body — esbuild + bare Rolldown parsers don't accept TS-only syntax in user-loaded modules. The runtime shape is unchanged.
  - **`esbuild` moved from peerDeps assumption to a direct dep**. Vite already ships esbuild, so the marginal impact on install footprint is zero.

  The `examples/docs-pyreon` consumer's `bun run build` now completes successfully end-to-end (see PR 7 — re-tested post-fix, prod bundle includes the migrated `reactivity.md` as a route-split chunk).

  382/382 specs passing. 11/11 validate-fast gates. typecheck + lint clean.

  **Still deferred** (open items for follow-up PRs):

  - **MCP integration** (`get_content_collection` / `get_content_entry` MCP tools) — out of scope for this PR; tracked separately.
  - **`pyreon doctor --check-content`** — out of scope for this PR.
  - **Real-Chromium e2e gate** against a rendered MDX page — PR 7's example builds now; a follow-up adds the gate.
  - **The `<Playground>` native-mode escape** — current iframe-sandbox approach works; native mode is an enhancement.

- [#1405](https://github.com/pyreon/pyreon/pull/1405) [`3b6fe59`](https://github.com/pyreon/pyreon/commit/3b6fe59045a3e689b92ebeda9e26f43d3dc11e0c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-C audit H1 — `defineContentRoute()` helper. The single highest-leverage feature in the audit. Pre-fix every consumer re-invented the same ~80-line async-body + Suspense + cast dance just to make a route load a markdown entry by slug.

  ```ts
  // Before — examples/docs-zero/src/routes/docs/[...slug].tsx
  import { Suspense } from "@pyreon/core";
  import { useParams } from "@pyreon/router";
  import { getEntry } from "@pyreon/zero-content";
  // ... 80 lines including async DocBody, Suspense wrap, ComponentFn cast, etc.

  // After
  import { defineContentRoute } from "@pyreon/zero-content";
  export default defineContentRoute("docs", {
    wrap: (entry, body) => <Layout entry={entry}>{body}</Layout>,
  });
  ```

  Override surface (all optional):

  - `fallback` — synchronously-rendered placeholder for `<Suspense>` (defaults to an empty `<article>` matching docs-zero / VitePress lineage; pass `null` to drop)
  - `notFound` — `ComponentFn<{ slug: string }>` rendered when the slug doesn't resolve
  - `wrap` — receives `(entry, body)` to inject layouts (frontmatter-driven layouts, sidebars, page footers)
  - `articleClass` — defaults to `'docs-content vp-doc'`; pass `null` to skip the article wrapper entirely (useful when `wrap` provides its own)

  Regression coverage: `_define-content-route.test.tsx` — 8 SSR specs covering registry-driven rendering, 404 fallback, custom notFound, wrap, articleClass: null, catch-all array params, empty slug for the bare `/<collection>/` route. Bisect-verified.

  Real-app proof: `examples/docs-zero/src/routes/docs/[...slug].tsx` migrated to the helper (80 → 60 lines, with the new shape exposing `PageMeta` + `Toc` via the `wrap` callback). Docs-zero builds 93 pages + 404.html on the helper-based route.

- [#1406](https://github.com/pyreon/pyreon/pull/1406) [`cde24f3`](https://github.com/pyreon/pyreon/commit/cde24f3184c3b1ec0a11806ffebbcfbde8298ad8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-D audit — search correctness. Seven items, 13 new bisect-verified specs.

  **C7** — index leaks fixed.

  - Frontmatter YAML block (`---...---`) stripped from `body` before indexing. Pre-fix ~12 KB on docs-zero shipped to the client untouched.
  - Heading text is no longer double-indexed (was in both the dedicated `headings` field AND embedded in `body`). Saves ~26 KB on docs-zero.

  **C8** — `useSearch` subscriber cleanup.

  - Pre-fix `debounced.subscribe(() => ...)` never disposed. Every `useSearch()` call accumulated a subscriber that outlived the component. Now query/open/debounced unsubscribes are all returned from the `onMount` cleanup.

  **H9** — MiniSearch instance refcounted; redundant computed collapsed.

  - The module-level `_instance` is now reference-counted via `acquireSearchInstance()` — when the last `useSearch` consumer unmounts, the cache is released so an SPA without a persistent `<Search>` reclaims ~200 KB.
  - `loadSearchIndex` now caches keyed by `catalogUrl` (a URL change triggers a rebuild).
  - The duplicate `_results: signal + results: computed` pattern collapsed to one `computed` since the inner signal was just being unwrapped.

  **M20** — `<RouterLink>` instead of `<a href>` on result rows.

  - Pre-fix every result click triggered a full page reload because the `<a href>` bypassed Pyreon's router. SPA-navigates now; `state.close()` runs before the navigation push so the dialog doesn't flicker across the route change.

  **M21** — focus management.

  - Capture the previously-focused element on open; restore on close (via Cmd+K, Esc, or Close button). Auto-focus the search input on open via a `queueMicrotask` after the dialog mounts.

  **M22** — `minQueryLength` option.

  - `UseSearchOptions.minQueryLength` and `SearchProps.minQueryLength` default to `2`. Single-character queries hit too broad a result set on docs-sized corpora; the floor cuts wasted MiniSearch passes.

  **M23** — `searchBodyMax` configurable.

  - `ContentPluginOptions.searchBodyMax` (default `1500`, accepts `Infinity` to disable truncation) replaces the previously-hardcoded magic constant. Documents the trade-off in the JSDoc.

  Regression coverage: `_search-correctness.test.tsx` — 13 specs across H9/M22/M23/M20/C8; `index-builder.test.ts` updated for C7 (heading-line drop + frontmatter strip + malformed-frontmatter graceful).

  Total: 427 specs pass (was 412 in PR C).

- [#1407](https://github.com/pyreon/pyreon/pull/1407) [`6ec729c`](https://github.com/pyreon/pyreon/commit/6ec729c28fbbb3fadc1bb80a84f59f9b608a70bd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-E audit — types correctness. Four items, 12 new bisect-verified specs.

  **C5** — Frontmatter JSON Schema now introspects Zod-shaped schemas.

  - Pre-fix the emitter always produced a fully permissive schema regardless of what the user wrote in `defineCollection({ schema })`, so IDE autocomplete only suggested `title` / `description` / `sidebar` — never the user's actual fields.
  - Now: when the schema looks like `z.object({...})` (has `_def.shape()`), the emitter enumerates top-level keys, maps each Zod type name to a JSON Schema type, unwraps `optional()`/`nullable()`/`default()` for required-vs-optional detection, and emits `additionalProperties: false`. Non-Zod schemas (Valibot/ArkType/Typia) still fall back to the permissive shape; per-validator adapters can land later without touching the call site.

  **C6** — Generated `.pyreon/content-types.d.ts` resolves under both `bundler` and `nodenext`.

  - Pre-fix used `import type * as ContentConfig from '<rel-path>/content.config'` (extensionless) which broke under `moduleResolution: nodenext` (requires explicit extensions) and didn't work without `allowImportingTsExtensions`.
  - Now uses the TYPE-POSITION `typeof import('...')` form which TypeScript resolves at type-check time, so it works under both resolution modes.

  **L2** — Emits `.pyreon/tsconfig.json` the user can extend.

  - Pre-fix the user had to remember to add `.pyreon/**` to their tsconfig `include` array.
  - Now `writeContentTypes` writes both `content-types.d.ts` AND a minimal `tsconfig.json` that includes just the `.d.ts`. Users can `"extends": "./.pyreon/tsconfig.json"` and the generated types flow in automatically.

  **L16** — `.pyreon/vscode-settings.json` non-clobber path documented.

  - Settings still emit to `.pyreon/vscode-settings.json` (NOT `.vscode/settings.json`) BY DESIGN to avoid clobbering user editor preferences. The JSDoc now spells this out explicitly so it doesn't read as a bug.

  Coverage: `_types-correctness.test.ts` (12 new specs spanning `isZodObjectSchema`, `zodTypeNameToJsonSchema`, `zodFieldToJsonSchema`, `buildJsonSchemaFromZod`, `buildSchemaForCollection`, end-to-end `emitFrontmatterSchemas`, `typeof import` shape, `renderPyreonTsconfig`, `writeContentTypes` BOTH-files emission, and L16 non-clobber).

  Total: 454 specs pass (was 427).

- [#1408](https://github.com/pyreon/pyreon/pull/1408) [`3b1bf06`](https://github.com/pyreon/pyreon/commit/3b1bf0697c14b4458a7aefc0f28e3625fa619ae2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-F audit — link + image rewriting. Two items, 24 new bisect-verified specs.

  **H7** — Local images now route through `<Image>`.

  - Pre-fix every `![alt](./hero.png)` emitted as a plain `<img>`, bypassing zero's image-optimization pipeline (auto srcset, blur placeholder, lazy-loading).
  - Now: when the image src starts with `./` or `../`, the emit-jsx layer emits `<Image src={import('./hero.png?optimize')} alt={...} />`. Absolute URLs and `data:` URIs fall through to `<img>`.
  - `Image` was added to the shared `BUILT_IN_COMPONENTS` list + re-exported as a built-in (`@pyreon/zero-content` → `@pyreon/zero`'s `<Image>`). The rewriter registers `Image` via `mdxComponentRef` so it auto-imports through `virtual:zero-content/components` — no user-side `import { Image }` boilerplate.

  **H8** — `[foo](./bar.md)` rewrites to route URLs.

  - Pre-fix every internal `.md` link shipped as a literal `./bar.md` href, 404-ing on every static host and confusing the in-app router on others.
  - Now: a plugin-supplied resolver rewrites relative `.md`/`.mdx` paths to `/<collection>/<slug>` (preserving any `#anchor` suffix). The resolver is conservative — non-`./`/`../` paths, non-.md targets (e.g. `./schema.json`), and files outside `/content/` all return `null` so the emitter passes them through.
  - Internal `/index` collapse so `./index.md` → `/<collection>` (matching the `deriveSlug` convention).

  Coverage: `_link-image-rewrite.test.ts` — 24 new specs spanning `isRelativePath`, `makeInternalLinkResolver` (8 specs covering happy paths, anchor preservation, nested dirs, `/index` collapse, `.mdx` extension, null passthroughs), and 3 end-to-end `compileMarkdown` specs.

  Total: 466 specs pass (was 454).

- [#1418](https://github.com/pyreon/pyreon/pull/1418) [`430f506`](https://github.com/pyreon/pyreon/commit/430f5060976836237ab0b71eca59dd3262f5f26b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `defineContentRoute` now emits `<title>` and `<meta>` tags from
  frontmatter via `@pyreon/head`'s `useHead`.

  Closes a real functionality gap: `defineContentRoute` reads
  frontmatter at SSG time but previously didn't surface `title` /
  `description` as page head tags — every consumer had to wire
  `useHead` separately or accept a blank `<title>`.

  Default behaviour (zero-config): the entry's frontmatter `title`
  becomes `<title>`, and `description` becomes both
  `<meta name="description">` and `<meta property="og:description">`.
  When `title` is present, an `<meta property="og:title">` is emitted
  too. Title-less entries skip `<title>` emission so the parent
  layout's default stays in effect.

  Override via the new `head` option:

  - `head: (entry) => UseHeadInput` — full control (canonical URLs,
    OG images, JSON-LD, etc.)
  - `head: false` — skip emission entirely
  - `head` omitted — use the default frontmatter-to-head mapping

- [#1375](https://github.com/pyreon/pyreon/pull/1375) [`46e192d`](https://github.com/pyreon/pyreon/commit/46e192d8fc82e4c7220f1144cb575b706c7eac45) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 5: built-in search — minisearch index builder + `<Search>` runtime component.

  The fifth piece of the markdown-driven Pyreon docs story. Adds a complete search layer: build-time index emission + lazy client-side loading + a default `<Search>` overlay with Cmd+K + debounced query + SPA navigation.

  Layers shipped:

  - **Index builder** (`src/search/index-builder.ts`) — `buildSearchIndex({ config, entries, root, outDir })` walks every searchable collection (defaults: `pages` searchable, `data` not — overridable via `searchable: true | false` on the collection definition), strips markdown body to plain prose, emits one `search-index-<collection>.json` per collection + a catalog `search-index.json` at the dist root. Chunked at 300 KB warn threshold, 1 MB error threshold (both overridable).
  - **Markdown body stripper** (`stripMarkdown`) — removes fenced code, inline code, HTML tags, link URLs (keeps link text), heading markers, emphasis markers, then collapses whitespace. Fast O(n) regex pass; good enough for the indexer's needs.
  - **Search runtime** (`src/search/search-runtime.tsx`) — `loadSearchIndex(catalogUrl?, fetchFn?)` fetches the catalog + every per-collection chunk + merges them into one shared `MiniSearch` instance. Idempotent at module scope — repeat calls share one in-flight `Promise`. `useSearch({ catalogUrl, debounceMs, maxResults, fetchFn })` is the headless state hook. `<Search />` wraps it with Cmd+K (or Cmd+/) keyboard shortcut + Esc-to-close + a `<dialog>` overlay + result list with click-to-navigate.
  - **A11y** — `<search>` landmark, `<dialog open aria-modal>` panel, `aria-label` on search input, semantic close button.

  29 new specs across `src/tests/index-builder.test.ts` (22) and `src/tests/search-runtime.test.ts` (7).

  366/366 specs passing. 11/11 validate-fast gates. typecheck + lint clean.

  **Plugin integration deferred to PR 7** (docs-pyreon spike). The current PR ships the public APIs (`buildSearchIndex`, `loadSearchIndex`, `useSearch`, `<Search>`); the spike will drive the build-time collection-walking integration shape inside the Vite plugin's `closeBundle` hook — letting real-app shape inform the contract rather than guessing now.

- [#1378](https://github.com/pyreon/pyreon/pull/1378) [`452904a`](https://github.com/pyreon/pyreon/commit/452904aa135159dd2f58383fe8d967eda21202b4) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 6: layout components + frontmatter JSON Schema emission.

  Sixth piece of the markdown-driven Pyreon docs story. Adds the two layout components every docs site needs + a frontmatter editor experience (autocomplete + validation in any `.md` file via the YAML extension).

  Layers shipped:

  - **`<Sidebar>`** (`src/components/Sidebar.tsx`) — reads `frontmatter.sidebar.order` + `frontmatter.sidebar.group` to build a grouped navigation tree. Items without a group fall under an empty bucket rendered first; named groups sort alphabetically. Active-link highlighting via a `currentPath` reactive accessor → router signal flips set `aria-current="page"` + `.pyreon-sidebar__link--active`. Optional `badge` field for "new" / "beta" annotations.
  - **`<Toc>`** (`src/components/Toc.tsx`) — page table-of-contents with scroll-spy via `IntersectionObserver`. Renders a flat list of level-2/3 headings (configurable via `minLevel`/`maxLevel`); the currently-in-view heading flips its `aria-current="location"` and applies `.pyreon-toc__link--active`. SSR-safe — when `IntersectionObserver` is undefined, emits the heading list without scroll-spy state. Supports an external `activeSlug` accessor for consumers driving scroll-spy from a router signal.
  - **Frontmatter JSON Schema emission** (`src/type-emit/frontmatter-schema.ts`) — writes one `<root>/.pyreon/schemas/<collection>.json` per `pages` collection (a permissive draft-07 schema requiring `title` + recognising `description` / `sidebar.{order,group}`). Wired into the plugin's `configResolved`/`configureServer` paths alongside `content-types.d.ts` emission.
  - **`.vscode-settings` snippet** (`writeVscodeSnippetFile`) — produces a `<root>/.pyreon/vscode-settings.json` snippet mapping each generated schema to its content glob via the standard `yaml.schemas` setting. Users copy-paste into their real `.vscode/settings.json` (we never touch their actual settings file).

  16 new specs in `src/tests/sidebar-toc.test.ts` (5 for `groupEntries`, 2 for `filterHeadings`, 3 for `defaultPermissiveSchema`, 2 for `renderVscodeSnippet`, 4 for `emitFrontmatterSchemas` + `writeVscodeSnippetFile`).

  382/382 specs passing. 11/11 validate-fast gates. typecheck + lint clean. Bundle budget bumped accordingly (Sidebar+Toc+schema emitter adds ~1.3 KB gzipped — well under any caller's perf budget; the layout pieces tree-shake away when unused).

  **Browser smoke tests for Sidebar+Toc deferred to PR 7** (docs-pyreon spike) — the spike will exercise both inside a real-Chromium environment so the component-render contract gets locked alongside the layout integration.

### Patch Changes

- [#1409](https://github.com/pyreon/pyreon/pull/1409) [`61af593`](https://github.com/pyreon/pyreon/commit/61af5936aa62f1789e6e9a5b1c35544b27382553) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-G — HMR + processor cache (audit C3+H4+H12)

  Three independent fixes:

  - **C3**: per-component virtual sub-modules. Compiled markdown emits
    `import { Foo } from "virtual:zero-content/components/Foo"` per
    referenced component instead of a barrel import. Edits to
    `src/mdx/Foo.tsx` now invalidate only pages that import Foo,
    instead of cascading through every `.md` page.

  - **H4**: schema-edit clears the compile cache. The cache key is
    content-based; a stricter schema added to `content.config.ts`
    would otherwise let unchanged `.md` files skip re-validation.
    `handleHotUpdate` now clears the cache before reloading.

  - **H12**: remark/unified processor reuse. Pre-fix every
    `compileMarkdown` call built a fresh processor (parse + frontmatter
    - gfm + directive + callout + codegroup + optional mdx). Two
      processors (mdx-enabled / mdx-disabled) are now cached at module
      scope; the per-file `remarkCallout` context (`{ source, warnings }`)
      rides through a module-level thread-local set immediately before
      `processor.run`.

  8 new specs cover the three contracts; bisect-verified.

- [#1423](https://github.com/pyreon/pyreon/pull/1423) [`b7ff610`](https://github.com/pyreon/pyreon/commit/b7ff610b1789e8c01d3fb4b29b5f71b6744ff0e8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Three structural fixes to the markdown pipeline:

  1. **VitePress-style `::: name` directive syntax** is now recognized — previously only the canonical `:::name` (no space) worked, so 87 occurrences of `::: code-group`, `::: tip`, etc. across the official Pyreon docs rendered as literal paragraph text. The pipeline now normalizes `::: name` → `:::name` before parsing, accepting both forms transparently.

  2. **`<CodeGroup>` (and other HTML-emitted components from remark plugins) now register their import**. Previously, raw HTML nodes containing `<CodeGroup labels={...}>` (emitted by the codegroup plugin) flowed through the JSX emitter verbatim without registering `CodeGroup` for import resolution — produced `ReferenceError: CodeGroup is not defined` at render time once the directive-syntax normalization (point 1) started actually firing the plugin. The emit step now scans raw HTML node values for PascalCase tag references and registers them via the same `mdxComponentRef` callback MDX JSX elements use.

  3. **`<CodeGroup>` panels now indicate the active tab via `data-active`** on the `.code-group__panels` container. Consumer stylesheets can target the active panel via `[data-active="N"] > :nth-child(N+1)` rules. Without this, all tab panels rendered stacked.

- [#1403](https://github.com/pyreon/pyreon/pull/1403) [`e9014aa`](https://github.com/pyreon/pyreon/commit/e9014aab2c9ef95030c169304e7586699544a333) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-A audit follow-ups — "fix-the-claims-and-silent-failures". Twelve items from the three-audit synthesis (architecture + perf/memory + DX). Bisect-verified at every layer.

  **Correctness (critical):**

  - **C4 — `defineComponents` brand is now runtime-enforced** (was type-only). The manifest promised the plugin refuses raw `{...}` objects with a clear build error; pre-fix no runtime check ever fired. `defineComponents` + `mergeComponents` stamp a non-enumerable `COMPONENTS_BRAND` symbol; `validateConfigShape` (called from `loadConfig`) rejects raw object literals on both top-level `components:` and per-collection `components:` fields with an actionable fix hint. Validation is no longer `__DEV__`-gated — a production-mode CI build no longer silently accepts `{ Foo: undefined }` typos.
  - **C9 — unclosed `:::tip` fence heuristic.** When a callout body extends near the file end (within 3 lines) with many headings (≥2) or many children (≥30), `remark-callout` emits a non-fatal warning the Vite plugin pipes through `this.warn(...)`. Pre-fix `:::tip` without a matching `:::` silently consumed the rest of the file.
  - **C10 — Shiki highlighter cache invalidates on `opts` change.** The first call's themes/langs used to be sticky for the process lifetime — a `theme: 'pyreon-dark'` edit in `content.config.ts` was ignored until full restart. Now the cached instance is keyed on a stable, order-independent JSON-string of `opts`; mismatched calls dispose the old instance and rebuild.

  **Correctness (high):**

  - **H5 — error path labels are Vite-root-relative.** `shortId` stripped to the last `/src/` segment, which broke click-to-open in monorepos with multiple `src/` directories. New `reportPath` emits `./packages/foo/src/content/docs/zero.md` (clickable in IDEs + terminals). Falls back to the legacy `shortId` when root isn't captured yet (config-load edge case).
  - **H6 — `:::warn` typo gets a `did-you-mean…?` hint.** Ratio-bound Levenshtein (≤ 50% of the longer string) — catches `warn` → `warning` (3 / 7), `not` → `note` (1 / 4); rejects noise like `qux` → `tip` (3 / 3).

  **Drift locks (low — single source of truth):**

  - **L10 — built-in components list deduped** into `src/_shared/built-ins.ts` (frozen, alphabetical). Scanner + validator both import; can't drift on contents or order.
  - **L11 — slug derivation deduped** into `src/_shared/derive-slug.ts`. `slugFromPath` is the shared primitive; `pipeline/parse.ts:deriveSlug` and the virtual-module's emitted `__zcSlug` both reduce to it via different prefix-stripping strategies (their contracts are different, but the index-collapse / extension-strip / Windows-normalise logic is one source).
  - **L12 — MiniSearch options deduped** into `src/_shared/minisearch-options.ts`. Both build-time `index-builder` and runtime `search-runtime` consume the same `MINISEARCH_OPTIONS` so `loadJSON`'s field-ref + scoring contract stays consistent.

  **Docs (low):**

  - **C1 + L1 + L14** — README rewritten: drops the false `import { z }` claim (the package doesn't re-export zod; BYO Standard Schema validator), names the `private: true` install caveat, adds a Conventions table covering every path/filename the plugin treats specially.
  - **L5** — PR-N tracking comments in `plugin.ts` replaced with a Responsibilities block.
  - Manifest's `defineConfig` description + mistakes list rewritten to lead with "BYO validator".

  **Tests (bisect-verified):**

  - `_shared-drift-lock.test.ts` — 6 specs locking L10 + L11 + L12.
  - `_callout-diagnostics.test.ts` — 13 specs locking C9 + H5 + H6.
  - `_components-brand.test.ts` — 8 specs locking C4.
  - 3 new C10 regression specs in `highlighter.test.ts`.

  Total: 434 specs pass (was 404). Each new fix bisect-verified by stashing the corresponding shared module — the matching specs fail loudly, restored → all pass.

- [#1404](https://github.com/pyreon/pyreon/pull/1404) [`be5437d`](https://github.com/pyreon/pyreon/commit/be5437dcb9e5c09b30c5ec3c87614a748bd3a5d8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PR-B audit C2 — kill the 2× markdown pipeline pass.

  Pre-fix the markdown pipeline ran TWICE per SSG build:

  1. Once for the outer client build's `transform` hook.
  2. Once for the SSG inner SSR sub-build's `transform` hook.

  Both invocations have their own plugin instance, so per-instance state couldn't bridge them — but they share the same Node process. A module-level cache keyed on `(id, FNV-1a(code), FNV-1a(opts))` survives across plugin-instance boundaries within the process, so the second transform skips remark + Shiki + esbuild entirely.

  **Measured wall-clock impact on `examples/docs-zero` (93 docs pages):**

  - Baseline (cache off): 13.21s
  - With cache (cache on): 8.75s
  - **~34% faster** on every SSG build.

  Cache mechanics:

  - LRU bound at 4096 entries (effectively unbounded for normal docs sites).
  - HMR / content changes invalidate naturally (FNV-1a key shifts).
  - Theme swaps in `content.config.ts` invalidate (the `highlighter` opts shape changes).
  - Search-index population on cache-hit path: re-stashes only when the collection+slug entry is absent (the outer build's `searchEntries` populates once; the inner SSR build's map is discarded anyway).

  Regression coverage: `_compile-cache.test.ts` — 8 specs covering:

  - Public `_resetCompileCacheForTesting` helper exists + is callable.
  - Plugin instance memoises identical input (cache HIT skips `compileMarkdown`).
  - Cache invalidates on content change (cache MISS triggers re-compile).
  - **Cross-instance sharing** — the SSG outer→inner SSR scenario: a second `content()` plugin instance hits the cache populated by the first.
  - Opts difference invalidates (`highlight: false` → `highlight: true` re-compiles).
  - Pipeline is byte-stable on repeat compiles (cache safety).
  - Content change → different output.
  - ID change → different slug.

  Bisect-verified: reverting `plugin.ts:transform`'s cache HIT branch fails 3 of the 6 plugin-level specs (cache-helper test + pipeline-idempotency specs still pass since they don't depend on the plugin).

- [#1422](https://github.com/pyreon/pyreon/pull/1422) [`c8c8b57`](https://github.com/pyreon/pyreon/commit/c8c8b57968cc2a4858602d9cecf05072d93a60a6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix two long-standing bugs in `@pyreon/zero-content`:

  1. **Search broken on subpath deploys** — `buildSearchIndex` hardcoded `url: "/search-index-X.json"` in the catalog, so a site deployed under `/<base>/` fetched from `https://host/search-index-X.json` (404) instead of `https://host/<base>/search-index-X.json`. The runtime `loadSearchIndex()` had the same bug — defaulted to `/search-index.json` regardless of `base`. Fixed:

     - `BuildIndexArgs` accepts a new optional `base` field; emitted catalog URLs are prefixed.
     - `loadSearchIndex()` default now derives from `import.meta.env.BASE_URL` (the standard Vite global), so consumers don't need any explicit configuration.
     - `@pyreon/zero` passes the resolved Vite `base` from `configResolved` into `buildSearchIndex` automatically.

  2. **Copy button missing `data-copied` attribute** — the `<CodeBlock>` copy button flipped its TEXT between "Copy" and "Copied" but exposed no DOM attribute for the copied state, so consumers couldn't style the confirm visual via CSS. Now emits `data-copied="true"` (or omits it) reactively.

- [#1397](https://github.com/pyreon/pyreon/pull/1397) [`6cdae79`](https://github.com/pyreon/pyreon/commit/6cdae79903cd00c96410dcc6bad39669d9b8898b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - perf(zero-content): truncate search-index body to ~1500 chars per page

  For a 91-page docs site the full stripped-markdown body exceeded the
  plugin's own 300KB warn threshold (719KB observed on docs-zero). Most
  search hits land in title (boost 3) / headings (boost 2) / description
  (boost 1.5) anyway, so truncating the body to the first 1500 chars
  (at a word boundary) shrinks the index without measurably affecting
  result quality. Measured impact: 719KB → 198KB on docs-zero (-72%).

  The 1500-char limit is currently hardcoded; tuning per project lands
  when a real use case surfaces.

- [#1397](https://github.com/pyreon/pyreon/pull/1397) [`6cdae79`](https://github.com/pyreon/pyreon/commit/6cdae79903cd00c96410dcc6bad39669d9b8898b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - feat(zero-content): wire build-time search index emission

  The plugin now writes `dist/search-index.json` (catalog) +
  `dist/search-index-<collection>.json` (per-collection chunk) during the
  build's `closeBundle` hook — closing the long-standing `// PR 5: search
  index emission` TODO at the top of `src/plugin.ts`.

  Per-collection entries are accumulated by `transform()` for every
  `.md` / `.mdx` file under a collection's path. The body text is
  extracted via the existing `stripMarkdown` helper (strips code fences,
  HTML tags, link syntax, headings, emphasis); title comes from
  frontmatter; headings from the markdown pipeline result. Searchable
  collections (default for `type: 'pages'`) get an index entry; opt out
  with `searchable: false` on the collection definition.

  The runtime `<Search>` component from `@pyreon/zero-content/search`
  already fetches `/search-index.json` lazily on first Cmd+K open — this
  PR closes the build side so the fetch resolves instead of 404'ing.

  Per-build state cleared in `buildStart` so dev → build doesn't leak
  stale dev-mode entries; SSG sub-builds also skip (gated on
  `resolvedConfig.command === 'build'`).

- [#1426](https://github.com/pyreon/pyreon/pull/1426) [`3f74a1e`](https://github.com/pyreon/pyreon/commit/3f74a1e580937e0774df23cb7356fde137107095) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Search>` no longer yanks the page to the bottom when opened.

  The component focuses the search input on open to make typing immediate. The `<search>` element itself is typically mounted near the end of the document tree (e.g. at the bottom of the app shell), so the `<dialog>` rendered inside it lives in document flow at THAT position even though `.pyreon-search__backdrop` is `position: fixed`. The browser's default focus behaviour scrolls the focused input into view — which on a tall scrollable page jumps the document down by several thousand pixels (while the visible fixed backdrop stays anchored at the top).

  `focus({ preventScroll: true })` opts out of the auto-scroll. The fixed backdrop already shows the dialog at the right visual position; the scroll-into-view was pure collateral damage.

- [#1424](https://github.com/pyreon/pyreon/pull/1424) [`a6a9abd`](https://github.com/pyreon/pyreon/commit/a6a9abd51cfd285abeb769d6c8886e4b1f8fa1c8) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two markdown-pipeline + runtime bugs surfaced by Playwright comparison of the docs-zero preview vs the original VitePress docs:

  1. **Markdown tables produced literal `unhandled mdast node "table"` comments instead of rendering as HTML tables.** remark-gfm parses pipe-tables into `table`/`tableRow`/`tableCell` mdast nodes, but the JSX emitter had no case for any of them — they fell through to the default unhandled-node branch and emitted the visible comment marker in the rendered page. Affects every page with a markdown table (CLAUDE.md-style "package overview" pages: dozens of pages, including the docs Overview).

     Now emits standard `<table><thead><tr><th>...</th></tr></thead><tbody><tr><td>...</td></tr></tbody></table>` with per-column alignment from the `table` node's `align` field threaded into each cell as `style={{ textAlign: 'left'|'right'|'center' }}`. Header cells use `<th>`; body cells use `<td>`. Tables without a body row emit `<thead>` alone.

  2. **`<Search>` rendered `[object Object]` as its only content when the dialog opened.** The component's reactive child was `{() => state.open() && <div>...</div>}` — when `state.open()` is true, the `&&` short-circuit returns the VNode itself. Some runtime paths normalize VNodes correctly from accessors; this specific accessor + `&&`-return shape produced a `String(VNode)` toString → `[object Object]`. Switched to a ternary returning `null` on the closed branch, which the runtime treats consistently as "no child" regardless of accessor shape.

- [#1417](https://github.com/pyreon/pyreon/pull/1417) [`9472463`](https://github.com/pyreon/pyreon/commit/947246396303c676498a45cdf3ea1711f72a5f96) Thanks [@vitbokisch](https://github.com/vitbokisch)! - refactor(zero-content): use core `cx()` + `createUniqueId()` helpers

  Replace string-concat class merging with `@pyreon/core`'s `cx()` across
  9 components (Tabs, PropTable, Details, APICard, Mermaid, Playground,
  Toc, CompatMatrix, Math). Mechanical sweep — output is identical.

  Mermaid's hand-rolled module-level id counter (`pyreon-mermaid-${n}`)
  replaced with `createUniqueId()` from `@pyreon/core`. The framework
  ID generator is SSR-safe and won't collide across re-mounts.

  No behaviour change. 662/662 tests pass.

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

- Updated dependencies [[`0e38332`](https://github.com/pyreon/pyreon/commit/0e3833212e93ec90994edfccb5f2966f9eb0e926), [`4529407`](https://github.com/pyreon/pyreon/commit/4529407d69ba0875568b5c78ff14e2850aa2d690), [`0c1ea1e`](https://github.com/pyreon/pyreon/commit/0c1ea1e89e4228e84367efd5d2cb334808955a25), [`e36bbe5`](https://github.com/pyreon/pyreon/commit/e36bbe52e7f1417a703b4e6ce23281c448d9132f), [`3d90e89`](https://github.com/pyreon/pyreon/commit/3d90e89b824d346a33732af929acdbc7fdd81094), [`75c39ea`](https://github.com/pyreon/pyreon/commit/75c39eac7cc8f4fc1f99586521c27a50bc9f9fb8), [`65ccdf2`](https://github.com/pyreon/pyreon/commit/65ccdf2ad95a16b676b58948acea51f957e5cf62), [`fc26160`](https://github.com/pyreon/pyreon/commit/fc26160ac2d3afba0adde20f61d94a4199519b59), [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd), [`510a410`](https://github.com/pyreon/pyreon/commit/510a410f196bb732d963bd357a6bc10993f794fd), [`a359e29`](https://github.com/pyreon/pyreon/commit/a359e2917567419655dd31c5d093d0a4479ba021), [`9eb24f6`](https://github.com/pyreon/pyreon/commit/9eb24f604e6e4be62ef4ad3ba33e0c3fa28e9906), [`7f89196`](https://github.com/pyreon/pyreon/commit/7f89196dd3d99f61b0bba032481b9d389fdd8264), [`5a38b69`](https://github.com/pyreon/pyreon/commit/5a38b69a2a2dc9a331c2e6a8a11375eebc532c63), [`698f514`](https://github.com/pyreon/pyreon/commit/698f514f44160e1955582b4573014bddba45a38e), [`f21a439`](https://github.com/pyreon/pyreon/commit/f21a439cfefd219b1c13f1b8d99dbfbbe949fd34), [`d543f36`](https://github.com/pyreon/pyreon/commit/d543f36150f11fe94b08fabed0887914fa9deb9f), [`8a9bc52`](https://github.com/pyreon/pyreon/commit/8a9bc52318841868badf907963bf99d7937ab735), [`6cdae79`](https://github.com/pyreon/pyreon/commit/6cdae79903cd00c96410dcc6bad39669d9b8898b), [`b90e67c`](https://github.com/pyreon/pyreon/commit/b90e67c296cc39b2438490f4330b836b78395c8d), [`25ddda0`](https://github.com/pyreon/pyreon/commit/25ddda0d540199a7177cf0ccd4b0cab78912986a)]:
  - @pyreon/core@0.33.0
  - @pyreon/runtime-dom@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/zero@0.33.0
  - @pyreon/head@0.33.0

## 0.1.0

### Minor Changes

- [#1370](https://github.com/pyreon/pyreon/pull/1370) [`071eb58`](https://github.com/pyreon/pyreon/commit/071eb581908ffde132c52e5c20e6616fab7dafec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New package `@pyreon/zero-content` — PR 1 of the dogfood-Pyreon-docs plan.

  Foundation only: package skeleton + the markdown-to-Pyreon-JSX pipeline foundation. Lets users start authoring `.md` files that compile to Pyreon components; later PRs add Shiki (PR 2), MDX components (PR 3), typed content collections (PR 4), search (PR 5), sidebar polish (PR 6).

  **Shipped in PR 1:**

  - **Package skeleton** mirroring `@pyreon/meta`/`@pyreon/zero` conventions (rolldown build, vitest config, manifest for `gen-docs`, MIT, README)
  - **Config helpers**: `defineConfig`, `defineCollection`, `defineComponents`, `mergeComponents` — pass-through factories with type inference + brand-symbol validation. Dev-mode `defineComponents` throws `TypeError` on non-function values (catches `{ Foo: undefined }` typos with the offending key named).
  - **Vite plugin** at `@pyreon/zero-content/plugin` (default export). Hooks `transform` on `.md`/`.mdx` files, returns Pyreon JSX. `enforce: 'pre'` so the user's `pyreon()` plugin processes the JSX after.
  - **Markdown pipeline** via `unified` + `remark-parse` + `remark-frontmatter` + `gray-matter`:
    - Frontmatter extracted as a plain JS object (zod validation lands in PR 4)
    - mdast → Pyreon JSX string emitter covering heading, paragraph, text, strong, em, inlineCode, code (with `data-lang`), link, list (ul/ol), listItem, blockquote, thematicBreak, image, break, raw html
    - Headings level 2-3 captured into a `headings: Heading[]` export for the TOC rail (PR 6)
    - GFM-style slug generation (matches `markdown-it-anchor` output so existing internal anchors keep working when content ports in PR 7)
    - JSX-sensitive characters escaped (`<`, `>`, `{`, `}`, `&`) so Pyreon's compiler sees literal text, not embedded JSX or expressions
    - Compiled `.tsx` module exports `frontmatter`, `headings`, `slug`, `default` (the page component wrapped in `<article class="content">`)

  **Tests + validation:** 75 specs across 4 files:

  - `emit-jsx.test.ts` (43 specs) — per-node behavior, slug edge cases, escape edge cases
  - `parse.test.ts` (12 specs) — end-to-end markdown → module shape, frontmatter parsing, heading capture, slug derivation incl. Windows paths
  - `plugin.test.ts` (8 specs) — plugin contract, `transform` for `.md`/`.mdx`, pass-through for non-markdown
  - `config.test.ts` (12 specs) — helper pass-through, `defineComponents` dev-mode validation, `mergeComponents` precedence

  **Bisect-verified**: neutering `emitJsx` to return an empty body fails 29 of 75 tests (the markdown-shape assertions); helper-direct tests still pass (validates the slugify/escape/config helpers are independently covered). Restored → 75/75 pass.

  **Gates green**: typecheck + lint + 11/11 `validate-fast` + `bundle-budgets` (new entry at 2048 bytes; actual gzipped main entry ~1.57 KB).

  **Next**: PR 2 plugs in Shiki + Pyreon themes + `pyreon-remark-callout` / `pyreon-remark-codegroup` plugins, ports `<Callout>` / `<CodeGroup>` from `examples/docs-pyreon`.

- [#1370](https://github.com/pyreon/pyreon/pull/1370) [`071eb58`](https://github.com/pyreon/pyreon/commit/071eb581908ffde132c52e5c20e6616fab7dafec) Thanks [@vitbokisch](https://github.com/vitbokisch)! - zero-content PR 2: Shiki syntax highlighting + custom markdown blocks (callout, code-group).

  Adds the pieces that turn the PR 1 markdown → Pyreon JSX foundation into production-quality content rendering:

  - **Shiki integration** — shared highlighter instance with `github-light` + `github-dark` dual theme baked into every code block. Default language set covers `typescript`/`tsx`/`javascript`/`jsx`/`json`/`bash`/`shell`/`html`/`css`/`scss`/`markdown`/`mdx`/`yaml`/`toml`/`diff`/`text`. Unknown languages fall back to `text` (no throw). Build-time cost only — the SSR output ships pre-rendered HTML.
  - **`:::tip` / `:::warning` / `:::note` / `:::danger` / `:::info`** container directives → `<Callout type="...">` JSX. Title attribute supported via `:::tip{title="..."}`; HTML-special characters in the title get entity-escaped. Body content renders through the full markdown pipeline.
  - **`:::code-group`** container with `[label]` meta on code fences → `<CodeGroup labels={[...]}>` tabbed JSX. SSR ships tab 0 visible; client-side tab switching is a single signal write (CSS class swap, no VNode reconciliation).
  - **New built-in components**: `<Callout>`, `<CodeGroup>`, `<CodeBlock>` exported from `@pyreon/zero-content`. Emit shapes locked by 28 new specs across `callout.test.ts` / `codegroup.test.ts` / `highlighter.test.ts`, all bisect-verified (revert the matching remark plugin / highlighter → each spec fails with the documented assertion).
  - **`compileMarkdown` is now async** — required for Shiki's async `codeToHtml`. `CompileOptions.highlight: false` opts out for tests / quick previews. The Vite plugin's `transform` hook is async.

  122/122 specs passing (75 PR 1 + 28 new + 19 PR 1 specs updated for async). Pipeline now: parse → frontmatter → gfm → directive → callout → codegroup → emit-jsx (with optional Shiki callback).

### Patch Changes

- Updated dependencies [[`7532eae`](https://github.com/pyreon/pyreon/commit/7532eaeff493327bb19f6c2adc94151638d61ceb)]:
  - @pyreon/zero@0.33.0
  - @pyreon/core@0.33.0
  - @pyreon/head@0.33.0
  - @pyreon/reactivity@0.33.0
  - @pyreon/router@0.33.0
  - @pyreon/runtime-dom@0.33.0
