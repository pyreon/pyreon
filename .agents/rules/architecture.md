# Architecture Rules

## Monorepo Structure

- All packages under `packages/` with `@pyreon/*` scope
- Examples under `examples/` — also part of the workspace
- Workspace resolution via `"bun"` condition — no build step for dev
- Dependencies between packages use workspace protocol

### Bootstrap

- `postinstall` runs `scripts/bootstrap.ts`, which rebuilds a package when its source-content hash differs from the one recorded in the gitignored `.bootstrap-cache.json`, when its `lib/` no longer hashes to what that recorded build wrote (a manual `bun run --filter=<pkg> build` from another revision — the manifest records BOTH halves, since source-only let a returned-to source skip over an out-of-band lib), or when its `lib/` is missing or broken. It is needed because Vite's config bundler resolves with `conditions: ["node"]` and reads `lib/*.js`, not source.
- Detection is content-based, not mtime-based: `touch`ing a file does not trigger a rebuild; change its content or delete `lib/`.
- You never need `bun run build` after cloning or creating a worktree. Re-run `bun install` (or `bun scripts/bootstrap.ts`) after a `git pull`/`checkout` that touches package sources, or example builds read stale `lib/`.
- A clean run is a hash walk (~80ms); a full rebuild takes ~45s.
- Safety layers:
  - A `lib/index.js` under 50 bytes counts as stale (crashed or empty build), both when detecting dirty packages and when checking the result.
  - Packages still dirty after the build are retried once, sequentially, via `bun run --filter='@pyreon/X' build`; success prints `[bootstrap] Retry recovered N package(s) …`.
  - If any package is still missing or stale afterwards, the script exits non-zero, including on the postinstall path. `PYREON_BOOTSTRAP_SOFT=1` lets the install complete anyway (builds then fail with confusing errors until you re-run bootstrap).
  - **Builds are bounded**: dirty packages build in dependency-ordered batches of at most `min(cores, memory ÷ 1.5 GB)` (`PYREON_BOOTSTRAP_CONCURRENCY` overrides). One unbounded `bun run --filter=… build` starts every build at once — a near-full rebuild measured ~88 processes and ~23 GB peak, which took 16 GB CI runners down so completely that neither a GNU `timeout` nor a step `timeout-minutes` fired (2026-10-22: every main CI run hung in Install until the job kill, triggered by a dependency edge that made one package's change dirty most of the repo). Bounded, the same rebuild peaked at 4.5 GB.

### The JSX of our own packages

A plain JSX transform writes `jsx('div', { class: props.class ?? 'row' })`: the prop is read once, when the component runs, and a signal behind it changes nothing. An app never sees this in its own code, because our compiler writes `class: () => props.class ?? 'row'`. A package on the list is compiled with the same compiler, so its code follows the same rules as the code of an app.

- **The list**: a package is on it when its `vl-tools.config.mjs` has `import { ownJsx } from '../../../scripts/own-jsx.mjs'` and `export default { build: { plugins: [ownJsx()] } }`. Give it `@pyreon/compiler: workspace:*` as a devDependency, so that a change of the compiler runs its tests. Nothing else: the build, the tests, the bootstrap hash and the CI cache keys read the list.
- **Output**: `ssr: true`, the JavaScript backend. It keeps the `jsx()` calls and makes no templates, so one file works in the browser, on the server and with every bundler, and is the same on every machine.
- **The compiler comes from its source** (`bun build packages/core/compiler/src/jsx.ts`, some 20 ms): no package has to be built first, and an old `lib/` of the compiler is never used. The version of that bundle is a part of the bootstrap hash of these packages only.
- **`const` or `let`**: the compiler repeats what a `const` taken from props holds at every place of use in the JSX, and there it is live. Use `let` (with `// oxlint-disable-next-line prefer-const` and the reason) for what must be read once: a value whose change must not mount the content again. A function that makes state (a `computed`, a map that it remembers) is called `use…` or `create…`: a const that holds such a call is never repeated. Under another name it can be, when an argument comes from a prop: `timelineKeyboard({ calendar, … })` was made again at every key press, and each one had its own state.
- **A condition in the JSX** (`{props.toolbar === false ? null : <Toolbar />}`) runs again at every change of what the prop reads, also when the answer stays the same, and then it makes its content again: the focus and what somebody has typed are gone. Put the answer into a `computed` (`{hasToolbar() ? <Toolbar /> : null}`), and give a list of buttons a `<For>`. The page looks the same, so `follows` does not see it: compare the elements, or the focus.
- **A prop that is read once** (`instance`, `palette`) is read once EVERYWHERE: into one `let`, and that goes to the parts inside. `props.instance` in one place of the JSX and the first instance in another show two things at once. Its sample in the follow test is `{ once: [a, b] }`.
- **Mark every exported component**: `export const Box = /* @__PURE__ */ nativeCompat(function Box(props: BoxProps): VNodeChild { … })`. In an app that comes from React or Preact the body of a component without the mark runs again with each render. The compiler writes `{() => props.children}`, a new function each time, so what the app shows inside starts anew: a typed text, the focus and the state are gone. `packages/ui/components/src/tests/own-packages-in-compat-apps.test.ts` wants the mark and a row for each of them. A component that takes its children apart, or calls them, shows each part with `_childInLayer` (see `<Tabs>` and `<FileDrop>`).
- **A row with a key keeps its element**, so read what can change where the row shows it, through a function: `const isActive = () => id === activeId()`. A `const isActive = id === activeId()` inside of the row is read once. Without a key the whole list is drawn again, which is right for a short one. `followsActs` (`@pyreon/test-utils/follows`) compares the page after a click or a new state with a fresh one.
- **What stays as it is written**: a call of `h()` (write `class: () => props.class`), and a spread whose OBJECT a prop chooses (`{...(props.on ? a : {})}`, read once; give the attribute a function instead). A spread of `props` itself or of `splitProps` stays live. A counter that goes up while a list is made (`n++`, then `{n}. {row.name()}`) shows its last number in every row, because the text is read later: use the index of `map`.
- **A signal without `()` in JSX** gets its call from the compiler, as in an app. Write `each={() => ids()}` or `{ids()}` in a package, so that the text means the same in both.

### Server-only code behind a `browser` export condition

A package whose main entry carries server-only code that browsers never run (`@pyreon/query`'s request scoping, #5019) splits it by export condition, with anything uncertain resolving to the FULL version:

- One shared module defines the public objects; the default entry (`src/index.ts`) installs the server part with a top-level call and re-exports the browser entry; the browser entry (`src/browser.ts`) is the same exports without it. Both re-export the same modules, so the build's shared chunks keep one copy of every class even when one process loads both.
- `exports["."]`: `bun` first (workspace source = the full version), then `pyreon-server`, then `workerd`, `worker`, `edge-light`, `deno` → `./lib/index.js`, then `browser` → `./lib/browser.js`, then `import` → `./lib/index.js`, then `types` (one `.d.ts` for both). Resolution follows KEY order: Wrangler resolves `workerd, worker, browser`, Vercel Edge `edge-light, worker, browser`, Vite's webworker SSR target and Jest's jsdom only browser conditions. `check-export-entries` invariant 6 enforces the order. Never add `node`: `vl_rolldown_build` builds a `node` target as a second, separate bundle written to the same file. Node and Bun never match `browser` and fall through to `import`.
- **`pyreon-server`** is the condition Pyreon's tooling owns for code that renders on a server, so Pyreon never depends on a runtime's condition names. `@pyreon/vite-plugin` (`server-condition.ts`, `configEnvironment`) adds it to every non-client environment (node and webworker SSR targets, custom server environments) and, when Vitest runs Vite (`isTestRunner`: `command: 'serve'` plus `process.env.VITEST` or `mode: 'test'`, never a build, whatever its `--mode` or `NODE_ENV`), to the client environment too: a DOM suite may render on the server, and the server build runs the same in a DOM. Vitest's browser mode therefore runs the default entry too; `query.browser.test.tsx` imports `@pyreon/query/browser` explicitly so real Chromium still runs the browser build. Document it for bundlers Pyreon does not configure (esbuild `conditions`, Rollup `exportConditions`, Jest `customExportConditions`).
- The browser build gets its own key (`"./browser": { bun: ./src/browser.ts, import: ./lib/browser.js, types: ./lib/types/browser.d.ts }`): the build tool creates entries from export KEYS only and ignores every condition but `import`/`node`/`require`/`default`. `check-export-entries` invariant 5 refuses a condition target no key builds, and any `node` condition.
- The default entry has a side effect: list it under `sideEffects` (`["./src/index.ts", "./lib/index.js"]`), or rolldown drops the install for an import that only uses re-exported names.
- The browser build must never run silently on a server. Decide it per PROCESS: when a request-owner reader exists (`_onRequestOwnerReader` from `@pyreon/reactivity/internal` notices `@pyreon/runtime-server` loading after the package) and the server part is not installed, make every public object throw a `[Pyreon]` error (wrap the methods only in that state, so a browser pays nothing). A per-call-site guard is not enough: the objects' inherited methods bypass it. Check the state per call, never latch it, so a default entry loaded later in the same process takes over. Put the error in `diagnose.ts`.
- `check-bundle-budgets` measures the `browser` target (what a browser bundle pays); give the default entry its own `check-import-budgets` scenario.
- `@pyreon/vite-plugin` sets `resolve.conditions` to Vite's `defaultClientConditions`: Vite REPLACES its default conditions with a configured list, so `['bun']` alone dropped `browser` from every Pyreon client build.
- **One rule says who gives its `bun` file** (`linked-source.ts` in `@pyreon/vite-plugin`): a package whose real path is outside `node_modules` (this repository's own ones, a user's workspace), in every environment: browser, dev server, web worker, each server bundle of zero. An installed package never does, because other packages keep files under `bun` that need the Bun runtime. Two `bun` entries are a choice of the runtime and no source either (`package-owner.ts`): one with a `node` beside it in a linked package, and any one under a `#…` name of the package that is the root of the build. A `#…` name that leads to another package counts as an import of that package. So never put `bun` into `resolve.conditions` of a config that the plugins return, for the browser or a server: it would reach every package. The plugin asks Vite's own resolver a second time, with `bun` added, only for a linked package. Three places of Vite ask no plugin, so the rule reaches them in another way: `new URL('…', import.meta.url)` gets the path of the file written into the code, the dev server's pre-bundle leaves a linked package outside (it holds the path of the source file, or the built code of a linked package without one; `checkPrebundle` asks each of these answers again at the next start, and lets Vite build the pre-bundle anew when one differs or cannot be read), and `url()` or `@import` in a stylesheet keep the built file. Vite's resolvers remember each look-up: `forget()` in `watchChange` clears them. A check that has to read `lib/` in this repository puts `shippedLib()` (`e2e-configs/shipped-lib-plugin.ts`) before `pyreon()`; an alias for each name would skip what the plugin does with it (the JSX runtime of a compat app). A tool that mounts components with the files its runtime loads has to answer `@pyreon/*` before the plugin (`atlas:project-copy` in Atlas's `discover/load.ts`).

## TypeScript config presets (@pyreon/tsconfig)

- The repo's TypeScript options live in one place: `packages/internals/tsconfig/` (`@pyreon/tsconfig`, private). `base.json` extends the published `@pyreon/typescript` (so every repo typecheck exercises the shipped consumer presets) and adds the repo delta: bun `customConditions`, `isolatedModules`, `jsx: preserve`, `allowImportingTsExtensions`, plus esModuleInterop/allowJs/declaration/declarationMap/inlineSources/noEmit/`types: [node]`. The root `tsconfig.json` extends it.
- Every `packages/<cat>/<pkg>/tsconfig.json` extends `@pyreon/tsconfig/lib.json` (no JSX) or `lib-jsx.json` (JSX in src/tests). Private tool packages whose tests import root `scripts/*.ts` use `internal.json` (no `rootDir`, else TS6059). Examples extend `example.json` (or `example-bun.json` for the standalone bun-typed ones). Path options use `${configDir}` so they resolve against the extending package.
- Consume presets by bare specifier plus a `"@pyreon/tsconfig": "workspace:*"` devDependency. Bun links workspace members only where they are depended on, so a bare `extends` without the devDep does not resolve.
- Per-package deviations (extra `types`, `paths`, `exclude`, declaration-emit blocks) stay in the package file on top of the preset. Change a repo-wide option in `base.json`, never in N files.
- Enforced by `scripts/check-tsconfig-presets.ts` (validate-fast + pre-push). `create-zero`/`create-multiplatform` `templates/` trees are user-shipped and not scanned; deliberate opt-outs go in its `EXEMPT` list with a rationale.

## CI Requirements

- Every package and example must have `"lint": "oxlint ."` and `"typecheck": "tsc --noEmit"` scripts
- Root `lint` and `typecheck` run via `bun run --filter='*'` to cover all workspaces
- Always verify `bun run lint` and `bun run typecheck` pass before committing
- Examples use `noEmit: true` in tsconfig (not `rootDir`) since they include vite.config.ts

## Package Layers (dependency order)

1. `@pyreon/reactivity` — standalone, no framework deps
2. `@pyreon/core` — depends on reactivity
3. `@pyreon/compiler` — standalone JSX transform (oxc-parser + magic-string, with a Rust native backend)
4. `@pyreon/runtime-dom` — depends on core + reactivity
5. `@pyreon/runtime-server` — depends on core + reactivity
6. `@pyreon/router` — depends on core + reactivity
7. `@pyreon/head` — depends on core
8. `@pyreon/server` — depends on core + runtime-server
9. `@pyreon/vite-plugin` — depends on compiler
10. Compat packages — depend on core + reactivity

## Performance Principles

Reconciler functions below live in `packages/core/runtime-dom/src/nodes.ts` unless noted. Each fast path emits a `runtime.mountFor.*` perf counter and falls through to the general path when its precondition fails.

- Compiled templates use `_tpl()` (cloneNode) + `_bind()` — zero VNode allocations.
- Reactive text writes `TextNode.data`, not `.textContent`.
- Signals keep their first subscriber in an inline slot (`_s1` tracked, `_d1` direct) and promote to a `Set` on the second; batch uses a pointer swap.
- `mountFor` is a keyed reconciler using LIS. `computeForLis` has three tiers: extend when `v > lastV` (append, O(1)); known slot when `tails[v] === v` (prepend and piecewise-monotonic shapes, O(1)); binary search otherwise. Only tier 3 counts `lisOps`, so a prepend costs 0 probes.
- `tryContiguousRemoval` (`removeFast`): a common-prefix + common-suffix `===` scan detects a single contiguous deleted run (`n < currentKeys.length` and `prefix + suffix === n`) and unmounts only those rows, skipping the key probes, stale scan and LIS.
- `tryContiguousInsertion` (`insertFast`), and `tryContiguousInsertionKeyed` in `mountKeyedList`: the same scan detects a contiguous inserted run where every old key survives in order (`n > currentKeys.length` and `prefix + suffix === oldLen`). Both mount the run straight into the live parent before the suffix's first anchor. Duplicate keys in the run follow `mountNewForEntries`' first-wins rule. Locked by `for-contiguous-insertion.test.tsx`.
- `handleFastClear` / `handleReplaceAll` (`clearFast` / `replaceFast`, with a keyed-array sibling in `mountKeyedList`): when the For's markers are the parent's first and last children, a clear or full replace runs one in-place `replaceChildren(startMarker[, frag], tailMarker)`; otherwise it walks nodes with `clearBetween`. Never swap the parent element (`cloneNode(false)` + `replaceChild`) even though it is faster — it drops the parent's delegated handlers, refs, observers and listeners. Locked by `for-clear-replace-fast.test.tsx`.
- `_elementDepth`: nested elements skip per-node DOM removal closures (they are removed with their parent).
- **Bulk detach** (`nodes.ts:detachNode`): a `<For>` mounted inside a freshly built element (`_elementDepth > 0` at mount) tears down with its rows' `removeChild` calls skipped — the element leaves the document as a unit right after — while every cleanup still runs (effects disposed, refs cleared). A 1,000-row × 6-column table unmount drops from ~9,000 removals to one: 2.83 → 1.36 ms in Chromium (react-table control 1.88 ms). The contract is the existing `_elementDepth` one, extended: any owner that tears a range down while its parent STAYS must remove that range explicitly (`<Portal>`'s bracket, Suspense's fallback bracket already do), never rely on its children's removers.
- `mountAccessorChild` (`mount.ts`) classifies a textish accessor child inside the binding's first tracked run, so it is invoked once at mount (via `createPolyTextCore`, same semantics as `bindPolymorphicText`). Keyed-array and VNode/null initials hand off to `mountKeyedList`/`mountReactive`, which sample once untracked and run again tracked. The hydration walker (`hydrateReactiveChild`, `hydrate.ts`) also samples untracked, because adoption needs the value before touching the DOM.
- `renderEffect` stores deps in a local array (lighter than `effect()`).
- **Hot module state lives on `const` holder objects, never in module-level `let`s** (`@pyreon/reactivity`: `_t` tracking frame, `_b` batch state, `_c` cleanup frame, `_sc` scope frame, `_tr` trace list). V8 compiles each access to a module-scope `let` from inside a function as a context-slot load plus a TDZ hole check and hoists neither across calls: an isolated probe measured ~1.9 ns to save/set/restore three `let`s versus ~0.1 ns for three fields on a `const` object; JSC showed no difference. Moving the reactivity state measured computed diamond −32%, 50-deep chain −26%, effect fan-out −8% on V8. Field names are one letter because a minifier renames a `let` but never a property. Locked by `reactivity/src/tests/no-hot-module-let.test.ts`. Other packages with hot module `let`s (runtime-dom mount state) are unmeasured candidates for the same treatment.
- Devtools work (`compId`, `_mountingStack`, `registerComponent`/`unregisterComponent`) is behind `__DEV__` and tree-shaken in production.
- Lazy allocation: `EffectScope._effects`, `LifecycleHooks.mount`/`.unmount` and `mountCleanups` start as `null`.
- `makeReactiveProps` copies on the first reactive prop in a single pass; a static-only component allocates no result object.
- The converted props object has a **null prototype**. On a `{}`, each per-instance accessor makes V8 mint a new hidden class per component (no two results share a map); a null-prototype object starts in dictionary mode and skips that. Measured 2026-11 on the 2,047-component deep-tree mount: `makeReactiveProps` ~165 → ~75 µs on-CPU, board 3.70–3.72 → 3.57–3.59 ms, retained bytes per object unchanged. Workarounds that keep `Object.prototype` (dictionary via `delete`, `setPrototypeOf` after the fact, computed-key literal getters) measured no faster. Consequence: read props with `Object.hasOwn` / `in`, never `props.hasOwnProperty`.
- `jsx()` hands a childless, keyless element's props straight to `h()` without copying, which also preserves getter props. Elements with children still copy, because `children` moves between props and the child list.
- `omit()` accepts a pre-built `Set<string>`; rocketstyle builds it once per definition.
- Unistyle `styles()` reuses a module-level Set and fragment buffer, cleared on each synchronous call.

## SSR

- `renderToString(vnode)` + `renderToStream(vnode)` with Suspense streaming
- Always call `mergeChildrenIntoProps(vnode)` before `runWithHooks`
- `runWithRequestContext(fn)` isolates context and store per request via ALS. Store isolation is automatic: `@pyreon/store` publishes its registry setter on a `globalThis` seam when loaded on a server, and `runtime-server` wires it at render time. `configureStoreIsolation` is only an override for a custom provider.
- Island architecture: `island(loader, { name, hydrate })` for partial hydration
