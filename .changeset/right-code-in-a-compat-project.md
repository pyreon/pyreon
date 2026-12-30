---
"@pyreon/lint": patch
"@pyreon/cli": patch
"@pyreon/compiler": patch
"@pyreon/create-zero": patch
---

Ordinary React, Preact, Vue, Solid or Svelte code is no finding any more in an app with `pyreon({ compat })` (#5578). `pyreon-lint`, `pyreon check` and `pyreon doctor` go by that option, so `doctor:ci` of a new `--compat` project stays green.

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
