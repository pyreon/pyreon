---
title: "Build Pipeline Mistakes"
description: "Common build pipeline mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### A user-controlled name interpolated as an identifier in generated code

`const __${name}_modules` broke on `docs-en` (#5004); `import new from './new.svg'`, an icon named `create-icon` (duplicate `createIcon`) and `"${fullPath}"` with a quote in a file name broke the same way. Every name that becomes a binding goes through `jsIdentifier` (valid, non-reserved, collision-suffixed with `_`, unchanged when already a free identifier; seed `taken` with the module's own bindings) and every string through `jsStringLiteral` (`singleQuotedLiteral` where a generator always emitted `'…'`), in `packages/zero/zero/src/codegen-literal.ts`. zero-content keeps a copy (`_shared/codegen-identifier.ts`) rather than importing `@pyreon/zero/internal`, which would force an exact-version `@pyreon/zero` peer (`check-stability-tier` rule 10); `codegen-identifier-parity.test.ts` fails when the two diverge. The original string stays the lookup key, and a name used as a URL path segment is `encodeURIComponent`-ed. Locks: `zero/src/tests/codegen-literal.test.ts`, `zero-content/src/tests/{virtual-collections,content-config-build,codegen-identifier-parity}.test.ts`.

---

### An alias for the main entry of a package only

It points at the folder, so the entry is `lib/index.js` (`main`), while `<package>/internal` goes through `exports` and the condition `bun` to `src`. The bundle then holds the package twice, and what the entry keeps in a module variable or marks with a `Symbol()`, the subpath does not see. Resolve the entry and every subpath the same way (zero's `resolveId` asks `this.resolve`, from the app and then from zero), and check the module list of a real build: no package from `src` and `lib` at once (`one-copy-build.test.ts`). State that has to cross such a border anyway is registry-keyed on `globalThis` (`request-scope.ts`).

---

### Loading a user config with Node's `import()`, and swallowing the error

Node resolves no extensionless relative import, no index file and no alias, so `import { schema } from './lib/schema'` failed, and the catch let the build ship every collection empty with no diagnostic (#5005). Load user TypeScript configs through Vite (the dev server's `ssrLoadModule`, or `runnerImport` with the app's `alias` / `tsconfigPaths` where there is no server), make a load failure a `[Pyreon]` error naming the file and carrying the original error's message and stack (a build throws, dev logs at error level and an edit retries), and warn when a config loads but declares nothing. Do not fall back to Node's `import()` when the runner fails: it re-runs every module the runner had already executed. The runner's one gap against Node, a relative `.cjs` import, is closed by serving the file as an ES module that `require()`s it (`commonJsFiles`); the first time a load touches a `.cjs` file it is evicted from Node's require cache with its non-`node_modules` descendants, whoever left it there (an earlier load, a restarted plugin instance, a second site, app code), and never again within that load, or a `.cjs` file another one `require()`s runs twice as two objects; eviction keyed on what one instance recorded left a restarted instance with stale entries forever. In DEV the config must load through the dev server's SSR environment (`ssrLoadModule`), never a standalone runner: the runner resolves `@pyreon/*` as externals with Node conditions (`lib/`) while the app's SSR graph uses its own conditions and `ssr.noExternal` (`src/`), so the config registered a copy the app could not share and the app's first page reaching the package failed with "Multiple instances" (the silent window only hid the config's own registration; plugin order and timing only decided whether it threw). The `.cjs` support lives in the plugin's `load` hook, scoped to modules whose importer chain reaches the config. The build has no SSR dev graph and uses the standalone runner. Every load goes through `loadContentConfig` in `plugin.ts`: serialised per plugin instance, a newer request supersedes an in-flight one (a superseded load that fails resolves null, never logs), and the files the load read (also when it FAILS) become the dependency set that reloads it. A dev reload marks stale only the config file, the edited file and the config's `.cjs` modules, never the whole dependency set (a linked workspace package the config imports keeps the instance the app shares). A config with no `collections` key (only `components` / `mdxDir`) loads with `collections: {}`; `null` or any non-plain-object is still the named error. Reference: `zero-content/src/config-loader.ts` (`viteRunnerLoader`, `emptyConfigWarning`).

---

### A compiler hook whose first test witness is a method that lowers BY NAME proves nothing — pick a receiver-TYPE-dependent method, then bisect

(`DeclTyping.value`, `useUrlState` list defaults, 2026-10). The first assertion for "the bare `tags()` call is typed" was `tags().length` → `.count`. Reverting the hook left it GREEN: `length` lowers by name on both targets, receiver type irrelevant. The same pass produced a second wrong conclusion in the other direction ("the core change is unnecessary — a wide probe emitted identical output with and without it"), because every method in the probe was also name-lowered. The witness that discriminates is a method whose lowering depends on a KNOWN array receiver: `tags().slice()` is `Array(x)` / `x.toList()` with the type and verbatim `.slice()` without it — which neither Swift nor Kotlin accepts. Bisect failed exactly the two specs asserting it, and passed on restore. **Rule: before trusting a hook is dead OR live, diff the full emit with it on and off over a method set that includes receiver-typed ones, and validate both targets with the real toolchains; a probe made only of name-lowered methods answers "does it matter for THESE" and nothing wider.** Reference: `packages/native/compiler/src/tests/native-url-state.test.ts` ("types the bare call …"), `infer-type.ts` (the callable-declaration branch).

---

### A plugin recognizer has THREE verdicts, and mapping a bail-out to "decline" turns a named warning into a generic emit

(the `useQuery` / `useStream` move, 2026-10). The parser's own `return null` after a warning means "I claimed this call, it cannot lower, drop the binding". Ported to a plugin as `undefined` ("decline — continue down the chain as if I were absent") it fell to the value-const catch-all and emitted `let q = useQuery({ api.query() })` — verbatim, uncompilable, and with the warning still printed above it, so the output read as handled. 24 golden entries moved; every unit test stayed green. `CallRecognizer` now returns a declaration, `undefined` (decline) or `null` (claim without declaring); a recognizer that warns returns `null`. Same trap one level down: the hook-specific destructure list only decides WHICH warning an unlowerable destructure gets (the lowering is the general arm), so dropping it changes no happy-path output and needs a failing-shape test to be load-bearing (`plugin-scan-seams.test.ts`, bisect-verified).

---

### Hook OWNERSHIP follows the import, not the runtime

(same move). `useFetch` drives `PyreonHttp`, but an app imports it from `@pyreon/hooks`; a plugin is loaded only when the app depends on its package and imports one of its `modules`, so putting `useFetch` in the http plugin would leave every endpoint-free app without it. Decide the owner from "which package does the author import this from", and let a fact cross plugins through a request source (`ParseContext.requests`) rather than a package edge or a `requires` — a hard `requires` makes every consumer load the owner.

---

### Porting a recognizer's happy path but not the shapes the core CLAIMED

(the `rx` move, 2026-10). The core's rx recognizer returned `null` for a computed member (`rx['filter'](nums, p)`), and a LATER arm — "an out-of-set `rx.<method>` must not bind `rx` as a value" — turned every such `null` into a claim. The first plugin port declined that shape (`undefined`), so it fell to the value-const catch-all and emitted `let r = rx["filter"](nums, …)`: uncompilable, no warning. Only the golden fixture for the shape (`rx-06`) caught it. Before porting a recognizer read every `return null` AND every later arm that special-cases its failure, and give each a fixture recorded from the PARENT. `rx.pipe` had the same split (namespace form claimed, standalone form declined).

---

### A plugin NAME claim is not a diagnostic: it renames foreign imports of the same name

(the `@pyreon/feature` move). Registering `calls: { defineFeature }` to keep the Tier-2 warning made `hook-binding.ts` treat a `defineFeature` imported from `./mine` as foreign and rename it `defineFeature_`, changing a fixture's output. A Tier-2 diagnostic only needs the callee as written, so `tier2Calls` matches it WITHOUT claiming the name. Claim a name only when the plugin lowers it.

---

### A generated fallback copy of a library's lowering caps what the library can own

(the `@pyreon/hooks` table, deleted 2026-10). The compiler kept a script-generated copy of the hooks service table so a zero-config `transform()` lowered `useShare` with nothing installed. A generated copy can carry DATA, never recognizers and emitters, so it made `useFetch` and every other code-shaped hook unmovable, and it was the last library named in the lowering. The fix was not a smarter generator but deleting the copy (hooks is discovered like every other library) and the CLI fallback that existed only for it. Prefer one source of truth and an explicit discovery step over a fallback that duplicates the source.

---

### Moving an element onto a registry claim can skip every check the old dispatch path ran on the way to it

(the Swift chart hosts, 2026-10; the Kotlin hosts reuse the fix as `warnUnreadKotlinAttrs`): `emitSwiftJsx` looks a tag up in the element registry BEFORE the generic preludes (spread-on-a-non-component, JSX-valued attribute no emitter reads). A tag that used to reach its emitter through `if (isChartHostTag(tag))` — AFTER those preludes — and is now claimed first silently loses both warnings: `<PieChart {...props}>` dropped its props with no diagnostic, byte-identical OUTPUT and every golden entry green, because the corpus had no spread on a chart. **When you move an emit behind a dispatcher, list what ran between the dispatcher's entry and the old branch, and keep it** (here one `warnUnreadSwiftAttrs` called at the top AND before a registry `emit`; a `retag` skips it because its result re-enters dispatch). Two companions found by the same move: the old bare-name match had no import guard, so a user's own `Legend`/`Cell` component was treated as a chart mark (the claim now requires the `@pyreon/charts` import); and a host's `@State` registration (`_hostStateDecls`) is spliced only when a component ends as a STRUCT — a stateless component lowers to a `@ViewBuilder func`, never reaches the splice, and the registration leaked into the next component AND the next compile (non-deterministic output; reset at emit start, and the func shape still cannot carry the state — give such a component a signal until it lowers to a struct). On Kotlin the same claim guard fixes the same hijack (`kotlin-chart-plugin.test.ts`); it has no host-state registration to leak. Locked by `swift-chart-plugin.test.ts` and `kotlin-chart-plugin.test.ts` (claim guard, spread warning, per-compile reset — each bisect-verified).

---

### A transform step that moves text without a map, inside a hook that returns one map

(#4418): the native compiler backend returned no map, and `@pyreon/vite-plugin`'s `transform` returned only the compiler's map although it also ran the JSX auto-import (adds an import line), the inline-`<Defer>` rewrite (removes one), island names, the compat rename, the validator rewrite and, in dev, the HMR signal rewrite and signal debug names. Vite composes maps between PLUGINS, not within one hook, so each unmapped step shifted every frame after it (the overlay caret landed 1–2 lines low) and `__sourceLocation` reported compiled lines. **Rule: every pass in the hook goes through `SourceMapChain` (`vite-plugin/src/source-map-chain.ts`) as positioned edits (`edit`), a step with its own map (`step`), or an end-of-module `append`; a step that changes text without a map makes `map()` return `null`, never a map that lies. A pass that reports a position from compiled text traces it back with `originalPosition`. A compiler emit change keeps the native `mappings` (`native/src/sourcemap.rs`) identical to magic-string's `hires: 'boundary'` map; `native-equivalence` / `fuzz-equivalence` / `plain-native-equivalence` compare them.** Residual: Vite's own JSX transform computes dev `jsxDEV` `lineNumber` from the plugin's output. Tests: `compiler/src/tests/sourcemap-positions.test.ts`, `vite-plugin/src/tests/source-map-chain.test.ts` (includes a real Vite dev SSR `ssrFixStacktrace` check).

---

### Rewriting SOURCE with raw text (`replaceAll` / `replace(/re/g)`) instead of by AST node range

(the vite-plugin NODE_ENV fold, #3791): the production-SSR fold did `code.replaceAll('process.env.NODE_ENV', '(      "production")')` on `@pyreon/*` files, so the same characters inside a string, comment, regex literal or template text were rewritten too. Zero's own `define: { "process.env.NODE_ENV": … }` key became `"(      "production")"`, invalid JS that failed the nested SSR build. A text match cannot tell an expression from a quoted spelling of it; the compat `className`/`htmlFor` rename had the same flaw and rewrote `const className = …`. **Fix: parse, find the real node, replace by `[start,end)`** (`@pyreon/vite-plugin` `ast-rewrite.ts`), skip write targets, keep length/line count so no source map is needed, gate the parse on a cheap substring check, and on a parse failure leave the code untouched rather than falling back to text. **Rule: any transform that edits source is positioned by the parser; test quoted keys, strings, comments, regex, template text vs interpolations, every read position and write targets, and re-parse the output.** Reference: `packages/tools/vite-plugin/src/ast-rewrite.ts` + `tests/ast-rewrite.test.ts` (bisect-verified). **Confirming a text match against the AST is only half of it: the positions must come from the parser too.** The dev debug names confirmed that `effect(` was a call, then looked for its closing paren in the text, and an apostrophe in a comment put the options argument into a nested call. `reactive-calls.ts` reads calls, argument counts, argument ends and module scope from one parse. **The same goes for a scan that only asks whether something is there:** a URL in JSX text hid the `<Text>` behind it (its import was missing), and a commented-out `export const count = signal(0)` made importers call `count()`. Text may say that there is nothing to look for, never what there is; the passes share one parse through `module-syntax.ts`. Where a miss breaks a page and a false hit costs bytes (the `innerHTML` sanitizer), the scan says yes in doubt.

---

### Forwarding `resolved.plugins` into a nested Vite build forwards Vite's own plugins too (#4892)

Zero's SSR/SSG plugins handed `configResolved`'s `resolved.plugins` to the inner `buildSsrBundle` as "the user plugins". That list is the whole chain (`vite:css`, `builtin:vite-resolve`, `native:manifest-compatible`, …), so the inner `build()` ran every internal plugin twice. It was harmless until vite 8.4 made the manifest pair unconditional: the first `native:manifest-compatible` deleted the manifest asset (`build.manifest` off in the sub-build) and the second read `.type` on `undefined`, failing every `zero build` in ssr/isr/ssg mode for anyone whose install resolved vite 8.4. The repo pins vite (root `overrides`), so only the post-publish smoke saw it. **Rule: the user plugins are the resolved entries that are also in the RAW `plugins` option a `config` hook receives — intersect by identity (`pickUserPlugins` + `collectUserPluginObjects` in `zero/src/ssr-build-shared.ts`), never filter by name prefix (third-party plugins use `vite:` too).** Lock: `zero/src/tests/ssr-build-forwards-only-user-plugins.test.ts` (real `resolveConfig` chain, both shipped call sites; bisect-verified). **Companion: the forwarded internals had been masking an un-threaded CSS setting.** The duplicated outer CSS plugins carried the CLIENT's CSS settings; once they were gone, the sub-build's `target: 'esnext'` became its `cssTarget`, modern CSS lowered differently, and a `?url` stylesheet hashed differently: every docs page linked a 404 stylesheet (Lighthouse). Anything the sub-build EMITS and the HTML LINKS must be produced identically, so `cssTarget`, `cssMinify` and the user's `css` block are threaded like `assetsInlineLimit`. Lock: `ssr-build-css-url-matches-client.test.ts` (two real builds, bisect-verified).

---

### One anonymous object shape keyed two ways gets two native types (PMTC `{ data: { id } }`, #3784)

A generated data component names its response at the render-callback parameter AND the `useQuery<T>` generic. The lifted struct for the parameter was keyed by its FIELD TYPES (`ref:Name` for the lifted inner object); the annotation site keyed the same shape as `obj{…}`, so the declared-shape lookup missed — Kotlin then synthesized a second class (`GetItemDataData` vs `GetItemDataChildrenData`) and Swift's single-field legacy fallback collapsed `{ data: T }` to the inner `T`. Same source line, two different compile errors. **Rule: a structural shape key must expand a reference to a declared struct into that struct's shape (`typeShapeKey(t, resolve)`), and every emitter's type site must ask the declared-shape map BEFORE synthesizing.** The class matrix is depth × field name (`data`/`items`/`children`/`result`) × arrays/optionals/equal siblings, compiled on the real toolchains — a one-field envelope is the sharpest case because it hits the single-field fallback. **Reporting corollary: static IR reach (`reachOf`) says what SHOULD lower; only the verifier says what DID — `reconcileReach` downgrades an operation whose module failed to compile to `web-only` with the compiler's own error, and an import the module never calls (`zodSchema`) must not be emitted, since PMTC warns on it by name and that blanket line then masquerades as the cause.** Reference: `packages/native/compiler/src/expr-utils.ts:typeShapeKey`, `emit-kotlin.ts:knownKotlinShape`, `packages/tools/lathe/src/verify/lower.ts:reconcileReach`; locks `native-nested-response-type-names.test.ts` + lathe `native-nested-envelope.test.ts` (bisect-verified).

---

### Evaluating page modules to collect static metadata can stall the index and run application effects

Dev search warmed markdown with `ssrLoadModule`, executing each page and its dependency graph even though the transform had already recorded every search field. Use `transformRequest(file, { ssr: true })` for metadata collection. Keep configuration loading separate. The real-Vite regression confirms catalog/chunk contents, asserts page effects stay dormant while indexing, and explicitly loads the page afterward as an execution control. Reference: `packages/zero/zero-content/src/plugin.ts`; test `dev-search-no-evaluation.test.ts`.

---

### Layout decisions every target must make belong in the engine, not a host file.

If the web host and a code generator both have to make a decision, implement it once in shared engine code. Legend placement used to live only in the web `canvas-host.tsx`. The native emitters drew every legend at the top, and even the one shared placement was off by 8px. Now `placeLegend(entries, area, position, opts, measure) -> { cmds, top, bottom, left, right, boxes }` in `packages/fundamentals/charts/src/engine/legend.ts` is the only implementation. The emitters pass a position and read the insets back. Only the insets a position can take are emitted, so the default (top) keeps its one-axis `pyreonShiftCmds(p, top)`. A prop that "does not lower yet" while every primitive it needs already crosses usually means a decision is stuck in one host.
  - Classify a shared offset by the coordinate space each caller reads. A left legend indents the plot, so plot hits subtract the indent. Legend entry boxes, the pager and the preset strip are laid out in canvas coordinates (drawn before the plot shift) and must read the raw x. `tapY` already draws this line: chrome reads raw, the plot subtracts the title.
  - A `toContain` check on the raw-x string passes against the bug because it is a prefix of the indented one. Assert through the next argument's separator. Device taps at hardcoded coordinates go stale when layout moves.
  - Locks: `charts/src/engine/legend-place.test.ts` (web) and `native/compiler/src/tests/chart-legend-position.test.ts` (both targets, real swiftc/kotlinc compiles of all four positions). The emitters must call `placeLegend` and never `renderLegend`.

---

### A user type named like a generated type shadows it silently.

PMTC merges the generated chart engine's struct/enum declarations into every file importing `@pyreon/charts` or its engine/SVG entry points and constructs them by bare name (`Slice(value:label:)`). A user `interface Slice` shadows the engine's, giving `invalid redeclaration` or type mismatches with no warning. The merge point detects the collision: `packages/fundamentals/charts/scripts/gen-native-engine.ts` generates `CHART_ENGINE_DECLARED_NAMES` from the same parse as the structs, and the charts plugin's `prepareIR` (`packages/fundamentals/charts/src/native-plugin/plugin.ts`) diffs it against user declarations. Only types are listed. Engine functions can overload, and engine constants are `private`, so warning on those would flag working code. On Swift the warning no longer fires: the engine ships in the Swift runtime, so every engine type name is Swift-reserved and the compiler renames the user's type (`Slice_`, see the runtime-name entry below); Kotlin still warns. Lock: `native/compiler/src/tests/chart-engine-shadow.test.ts` (kotlinc failure plus the renamed twin passing, Swift renamed and compiling; a totality spec fails if a struct is missing from the list).

---

### A library plugin that leaves the compiler needs its tests, its stubs and its scope values to leave too, or the compiler still depends on it.

The charts plugin looked finished once its emitters moved, yet the core still imported its theme tables for `<PyreonUI mode>` / `<ColorModeProvider>` scope handling, the compile gates appended its engine stubs, and ~60 tests read its tables. Close each seam generically: a plugin `scopes` provider (the core owns the plumbing, the plugin the value), a plugin `stubs` augmentation passed as `ValidateOptions.augment`, and a plugin-API subpath (`@pyreon/native-compiler/plugin-api`) the plugin is boundary-tested to use. Tests keep running in the compiler's package (it owns the toolchain lanes) and load the plugin by RELATIVE path — a `devDependency` back to the library is a package cycle. Golden fixtures may move without moving their hashes because the key and compile filename name no directory.

---

### A decline whose reason is a data shape calls for an API change.

`<MapChart>` was declined because GeoJSON `coordinates` is `number[][][]` or `number[][][][]` in one field. The fix was a new accepted prop shape (`GeoShape[]`, already normalised to rings) rather than a new lowering; the web-only GeoJSON shapes warn individually. Compile any remedy a diagnostic recommends: `geoShapes(json)` is itself web-only, so suggesting it just swaps one warning for another. A theme token meaning "inherit" (`background: ''`) is not a colour; resolve defaults derived from it where light/dark values are still raw (`chartThemeFields` derives `pageGround` once), not in the consumer. Reference: `packages/native/compiler/src/chart-hosts.ts` (`geoShapesAdapter`, `geoValuesAdapter`, `CHART_THEME_SOURCE.borderColor`); lock `chart-hosts.test.ts`.

---

### Do not access a data-keyed dictionary object with ordinary property operations.

When keys come from data, `key in obj`, `obj[key]` and `obj[key] = v` consult `Object.prototype`, and `__proto__` hits an accessor. Test with `Object.hasOwn`; write with `Object.defineProperty` or use a null-prototype object. Program-supplied keys are fine with ordinary access.
  - Read side: `.strict()` in `packages/fundamentals/validate/src/composition/object.ts` used `key in known`, so keys like `toString` or `constructor` bypassed strict mode. Lock: `validate/src/tests/strict-prototype-keys.test.ts`.
  - Write side: `packages/tools/lathe/src/input/yaml.ts:setKey` assigned `map[key] = value`, so a `__proto__` key replaced the prototype and vanished from the IR. The `.json` path (`JSON.parse`) already defined it as an own key; when two readers of the same data disagree, the divergence finds the bug. Lock: `lathe/src/tests/yaml-prototype-keys.test.ts` (the `constructor` case is a companion, not the lock — plain assignment defines it).
  - A recursive merge, clone or codec that copies keys from its input is a data-keyed write even though no "dictionary" is in sight: `deepPatch(await res.json())` hands it a `JSON.parse` result. `deepMerge` in `@pyreon/store` and `@pyreon/state-tree` did `out[key] = value`, so a nested own `__proto__` key became the merged object's prototype and the schema parse read optional fields the payload never had as own keys; the server island codec did the same in both directions (encode dropped the key, decode grafted it). Define a `__proto__` key with `Object.defineProperty` (keeping the input's shape, as `JSON.parse` does) and read the other side with `Object.hasOwn`. Locks: `store/src/tests/deep-patch-own-proto-key.test.ts`, `state-tree/src/tests/deep-patch-own-proto-key.test.ts`, `server/src/tests/island-codec-own-proto-key.test.ts`.

---

### Decide emit syntax from where the text goes, not from the node's AST parent.

`templatizeComponentChildren` splices a component child into a call argument (`_mountChild(<Button/>, __root, null)`); `collapseRocketstyle` then rewrote `<Button/>` and added JSX braces because its AST parent was still a `<div>`, producing `_mountChild({__rsCollapse(…)}, …)`. Braces, parens, semicolons and `return` depend on emit position; once another pass relocates text, the parent no longer answers that. The relocating pass declares it: JS marks hole nodes in `argPositionNodes` (`compiler/src/jsx.ts:bracesForParent`); Rust clears `parent_is_jsx` across the hole walk, saving and restoring it because holes nest. The native half only breaks when the templatized element is itself a JSX child, so a per-backend bisect is only as good as its corpus. `verify-modes` (every example × mode) is the gate that catches combined-option bugs; run it when flipping a default. Lock: `compiler/src/tests/collapse-absorbed-hole.test.ts`, which reparses the output with `oxc-parser`.

---

### A `_tpl` bind must not mount components before the component around it has run.

Pyreon passes component children as arguments (`h(Comp, props, ...children)`). In `<PyreonUI theme={t}>{_tpl(…)}</PyreonUI>` a bind that runs at the call mounts the subtree before `PyreonUI` calls `provide(theme)`, and rocketstyle descendants crash with `Cannot read properties of undefined (reading 'base')`. Pyreon's rules today:
  - An element directly in a component is built where it is mounted (flag 1, `LateItem`), so it is inside the provider. One that is kept in a `const` or a prop and shows anything but known things is built where it stands; the fix there is a function, `{() => <h1>{useCtx()}</h1>}`.
  - `templatizeComponentChildren` (default on in `@pyreon/vite-plugin`) absorbs component children only in the trailing `[element*][component+]` shape. Multi-child component parents (identifier or member tag), namespaced tag parents, fragments and expression containers bail to `h()`.
  - This class needs a provider above a templatized element, which synthetic fixtures rarely have. Run the real-app `ui-showcase-regression` e2e for any template-emission change.

---

### A name-shadow check must cover every binding form.

`@pyreon/vite-plugin`'s JSX auto-import skips names already declared, but its regex only matched `const ${name}\b`. `const { Form, Text } = createForm(schema)` bound `Text`, the pass injected `import { Text } from '@pyreon/primitives'`, and the build failed with `Identifier 'Text' has already been declared`. Match simple, object-destructured, array-destructured and renamed bindings. Bias an injecting transform toward not injecting: a false positive (`const { Text: Renamed }` treated as shadowing) costs an explicit import; a false negative costs a build. Lock: `vite-plugin/src/tests/jsx-auto-import.test.ts`.

---

### Choose the parser dialect by the same rule in both compiler backends.

Rust `SourceType::from_path(filename).unwrap_or_default()` fell back to plain JavaScript for unknown names; TypeScript then failed to parse, the panic was caught, and the source came back unchanged with no JS fallback. Both Rust entry points now mirror the JS `getLang` (`.jsx` → JSX, else TSX; the plain pre-pass adds `.ts` → TS and `.js` → JS). `#[napi(catch_unwind)]` makes a native panic fall back to JS; a stack overflow is not an unwind and stays uncatchable. Vary the filename in compiler specs. Lock: `compiler/src/tests/template-escape-audit.test.ts` (five filename shapes, both backends).

---

### Quote PMTC string literals with the per-target quoter, never `JSON.stringify`.

JSON leaves Kotlin's `$` interpolation marker alone (`'due: $total now'` reads a signal named `total` on Android), emits `\f`/`\b` that Kotlin lacks, and emits `\b`/`\f`/`\uXXXX` that Swift lacks (Swift spells `\u{X}`). Use `kotlinStr`/`swiftStr` from `packages/native/compiler/src/string-literals.ts`; non-strings may keep `JSON.stringify`. Related rules:
  - Sanitise identifiers universally (`swiftIdent`/`kotlinIdent`) so declaration, memberwise init and member access agree. String-literal-union enum cases go through `enumCaseNames` (a plain identifier unique within the union; the declaration keeps the raw value, Kotlin declares every entry backticked). A Swift struct with a renamed field gets `CodingKeys`.
  - Keep `parseInt(s, radix)`'s radix. Coerce Double concat operands with the runtime's `pyreonNumberString` (ECMAScript `Number::toString`) so `250.0` prints as JS prints `250`; `toFixed` lowers to the runtime's `pyreonToFixed`, never printf (`%.Nf` breaks exact ties to even).
  - When a correct helper exists, audit for sites that bypass it by grepping the raw primitive (`JSON.stringify(`, `.join(`, `${f.name}`).
  - This is a security boundary, not only correctness: shared source (and an OpenAPI spec lathe turns into it) is text that must stay text on device. A Swift raw string `#"…"#` is NOT safe for a spliced value, because `\#(…)` still interpolates in it. A `.regex()` written raw ran arbitrary Swift. Use `swiftStr`, which writes an ordinary escaped string.
  - A value spliced into an enum case or identifier is checked first: against a fixed list (HTTP method, flow `<Handle position>`) or against identifier characters (theme token names, rocketstyle state and property names). An unknown value gets a warning and is never emitted.
  - Lock: `native/compiler/src/tests/native-emit-quoting-gate.test.ts` scans every plugin and compiler emitter for `JSON.stringify(` and raw `#"${`. Each allowed use is listed with its reason. `native-emit-literal-breakout.test.ts` compiles breakout payloads through every fixed site and lexes the Swift and Kotlin output for code-context hits.
  - Known limitation: `inlineValueConsts` (`emit-swift.ts`) substitutes each value const at every use with no sharing, so a chain where each const references the previous twice grows exponentially.
  - Lock: `native/compiler/src/tests/native-string-literal-quoting.test.ts` (real swiftc/kotlinc).

---

### `@pyreon/vite-plugin` has one source-file walker; keep it that way.

Two copies both skipped `lib`/`dist`/`build` at any depth, so a `src/lib/store.ts` store never reached the signal registry and rendered its signal's function source. `collectSourceFiles` in `vite-plugin/src/index.ts` skips build-output dirs only at the walk root or beside a `package.json`, and the `.ts`/`.js` scan runs before the extension gate. Build output is otherwise known from the CONFIG and from earlier builds, never from a folder name: the walker also skips every directory `build-output-dirs.ts` reports (each environment's `build.outDir`, `publicDir`, `cacheDir`, plus every out dir a previous build of the project recorded in `<cacheDir>/pyreon-build-outputs.json` at `writeBundle`). Without it a custom `outDir` (`dist-ssr`) was scanned and a server bundle's `island()` calls entered the client islands registry. Lock: `vite-plugin/src/tests/prescan-skips-build-output.test.ts` (real `vite build`s). Related rules in the same file, locked by `vite-plugin/src/tests/audit-2026-09.test.ts`:
  - Decide the sanitizer auto-import on parsed usage, not a raw `innerHTML[=:]` text match, and append the import rather than prepend it after the source map is built.
  - Decide whether a file is framework source (and so exempt from the compat JSX-runtime redirect) by its package name, not by `/packages/` in its path (`_isPyreonWorkspaceFile`).
  - Skip `node_modules` and honour `include`/`exclude`.
  - Probe `ssrTemplate` capability from the project root, not from whichever module transforms first.
  - Reject cross-origin POSTs to the dev LPIH endpoint.

---

### A scan for a transform's markers must accept every spelling the transform accepts.

The Plain Mode pre-pass recognises `state`/`derived` by import source, so `import { state as s } from '@pyreon/core/plain'` compiles. The signal-export scan now reads the module's own import specifiers (`vite-plugin/src/signal-exports.ts:plainMarkers`). The transform gate and the prescan must also agree on extensions (`.ts`/`.mts`/`.js`/`.mjs`/`.cjs`/`.cts`). Lock: `vite-plugin/src/tests/plain-mode.test.ts`.

---

### A root-level config file can only import what the root package declares.

A monorepo root usually declares little, so `atlas.config.ts` could not import workspace packages (`@acme/ui-theme`) or `@pyreon/core`. Resolve config imports by looking up workspace package names, and fall back to Node resolution from a base that declares the dependency. Apply this only to the config: a component that cannot resolve an import has a real dependency bug. Make an exports-map helper's caller say whether it wants types or a loadable entry; preferring `types` for a loader lands on `index.d.ts`. Lock: `atlas/src/discover/tests/config-resolution.test.ts`.

---

### A default-on transform must not inject an import the app cannot resolve.

The `ssrTemplate` fast path injects `import { _ssr, _esc, … } from "@pyreon/runtime-server"`. Under strict layouts (bun isolated, pnpm strict) a transitive dependency is not importable from app source, and resolving it from the plugin's location is unsafe because `renderToString` recognises `_ssr` output via `instanceof RawHtml` — a second copy breaks it. `@pyreon/vite-plugin` therefore defaults `ssrTemplate` to auto: it enables the emit for the SSR graph only when `@pyreon/runtime-server` resolves from the app (probed once, cached in `ssrTemplateAuto`); otherwise it uses the `h()` SSR path. The compiler primitive stays opt-in (`ssrTemplate === true`). Run every SSR e2e suite (`ssr-node`, `ssr-showcase`, `islands-showcase`) for SSR-compile changes, because resolvability differs between `@pyreon/server` and `@pyreon/zero` apps.

---

### Never call `require()` in a `type: module` package.

Import statically at module top. In the browser `require` is undefined; in Node ESM it throws `ReferenceError`, and inside a `try/catch` that degrades the failure is silent (a `require('node:crypto')` in `zero/src/https/cert.ts:expiryOf` once made every dev certificate expire in 24 hours; a `require('node:fs')` in `@pyreon/lint` made `require-browser-smoke-test` match zero packages under Node). Bun defines `require` in ESM, so a bun-run suite cannot catch this; reproduce with a `.mjs` under real `node`. Rolldown rewrites the call to a `__require` shim, so grep source, not `lib/`. Enforced by the `pyreon/no-require-in-esm` lint rule (error; `.cjs`/`.mjs` override the package `type`; `typeof require` checks and local `require` bindings are allowed). Locks: `lint/src/tests/no-require-in-esm.test.ts`, `zero/src/tests/https-internals.test.ts` ("ESM discipline", static check), `code/src/tests/code.browser.test.tsx`. Methods that only run against a live browser resource need a real-Chromium test that exercises them, not just the no-resource bail.

---

### Read a library's state through its API, not a guessed DOM class.

The `@pyreon/code` minimap checked `classList.contains('cm-dark')`, but CodeMirror 6 uses hashed classes, so dark editors got a light minimap. Use `view.state.facet(EditorView.darkTheme)`. Assert the rendered effect (the canvas `fillStyle`), not class presence. Lock: `code.browser.test.tsx`.

---

### A CLI wrapping a plugin-driven build must delegate, not duplicate, the plugin's post-step.

`zero build` is a single `vite build`; the plugin chain owns client, server bundle, `template.html`, prerender and adapter. A duplicated pipeline built divergent trees and deployed a server without `template.html`. Rules: never `catch {}` a deploy-artifact step — an explicitly configured adapter failure fails the build, an auto-selected one logs; recursion-gate env flags live in one module (`packages/zero/zero/src/build-flags.ts`); a flag leaked from a parent process prints a notice instead of silently disabling the post-step. Locks: `packages/zero/cli/src/commands/build.test.ts` (one server bundle, template beside the entry, no `dist/output`) and `zero/src/tests/integration/build-post-step.test.ts`.

---

### Cap dependency ranges below any major that removed the API you use.

TypeScript 7 removed the classic Compiler API; `typescript: ">=5.0.0"` resolved to it and parse-backed tools crashed with `Cannot read properties of undefined (reading 'ESNext')`. Rules:
  - Use `">=5.0.0 <7.0.0"`, not a bare `>=X`.
  - Cap only the package that calls the API. A peer cap on a package that does not (`@pyreon/typescript` holds JSON presets) makes npm refuse the install and protects nothing.
  - A tool loads its parser through the package that depends on it, never from the project: `packages/tools/cli/src/typescript.ts:loadTs` resolves `typescript` from where `@pyreon/compiler` is installed. The project's copy can be TypeScript 7, which installs under the same name without the API.
  - A dependency the shipped `lib/` always imports is a `dependency`, not a `peer`.
  - Guard at the use site, not at import time: `packages/core/compiler/src/ts.ts:assertClassicTs` runs before each `ts.createSourceFile` and throws a `[Pyreon]` message naming the override that forces TypeScript 7. `diagnose.ts` has an `ERROR_PATTERNS` entry for `reading 'ESNext'`.
  - `bun install --frozen-lockfile` accepts the stale range metadata in `bun.lock`; do not stage lockfile churn for a range cap.

---

### Deciding "is this a component?" from a tag-name STRING (#4368).

`jsxTagName` returns `''` for a member tag, so every site that tested the first character of that string read `<m.X>`, `<UI.Button>`, `<Ctx.Provider>` and `<motion.div>` as DOM elements: their props compiled to unbranded `() => props.b` (the component received a function; pyreon.dev's lazily imported `<m.ScalingChart>` threw on `props.scaling.sizes`), spreads lost `_wrapSpread`, and a sole template child was built before the component's setup. Both backends agreed, so the equivalence oracles could not see it. Separately the identifier rule differed: JS read `<_Foo>` as a DOM element (and templated it as `<_foo>`), native as a component. **Rule: one element-level predicate decides** — `isComponentElement` (jsx.ts) / `is_component_element` (lib.rs): a member tag is always a component, a namespaced tag never, an identifier is a DOM element only when its first character is ASCII `a`–`z` (the rule TypeScript, esbuild, oxc and Babel use to pick a string tag), so `_Foo` / `$Foo` are components. Never re-derive it from `jsxTagName(…)`. Locks: `compiler/src/tests/component-tag-forms.test.ts` (metamorphic: a member tag emits exactly what the identifier-bound component does, every shape × mode × backend), the member-tag arm of `fuzz-equivalence.test.ts` (same oracle over the grammar), `runtime-dom/src/tests/compiled-member-component-props.test.tsx` (mounted, both backends). Residual: a capitalised hyphenated tag (`<My-El>`) is still a component here while TypeScript treats it as intrinsic.

---

### Both compiler backends must share one traversal reachability for any rewriting pass.

When JS and Rust reach different nodes, they diverge, and bugs in the overlap where both agree stay invisible to a hand-curated corpus. The signal auto-call rule: reach nested function bodies (shadow-aware) and nested JSX; an exactly-bare signal (parens and TS layers transparent) as a DOM attr/child in a re-emitted region stays bare so both runtimes bind it reactively; template-path bindings call it because they assign the value. Never write a catch-all arm that returns "handled, emit nothing" — unrecognised static attributes must fall through to the dynamic path, or they vanish. Duplicate plain JSX attributes dedupe last-wins in the template path (the HTML parser would pick the first) and emit `duplicate-jsx-attr`. Seeded grammar fuzzing covers the combinatoric space: `packages/core/compiler/src/tests/fuzz-equivalence.test.ts` (300 seeds × client/SSR in CI). Hand-written corpora and fuzz grammars only reach the shapes someone thought of: on main 7 REAL repo files emitted differently (#4851), from three native-only shortcuts — `is_dynamic` returned `true` for every `new` (so `client={new QueryClient()}` became `_rp(() => new QueryClient())`, a new client per read), component-props registration matched a few statement shapes instead of JSX anywhere in the function (so props used in a `.map` callback's JSX were one-time reads), and an expression-position fragment inherited the outer component's sole-child flags. **Rule: a shape-by-shape matcher in one backend where the other walks every child is a divergence waiting for real code; use a generic `Visit` walk. And compile the real corpus:** `real-files-equivalence.test.ts` compiles every tracked `.tsx` (Plain pre-pass, client, client+tcc, SSR, `ssrTemplate`) through both backends and fails on any byte difference; the minimal shapes are in `backend-parity-real-file-shapes.test.ts`.
  - **The same reachability must also hold across EMIT PATHS, not just backends.** A rewriting pass that runs only inside one path's slicer silently skips every other path, and both backends agree on the skip. The auto-call ran inside `sliceExpr` (template `_tpl` element, wrapped expressions) but the h() path's walk never rewrites an identifier, so `onClick={() => count.set(count + 1)}` was called on `<button>x</button>` and left bare on `<Button/>`, a childless `<div/>`, a spread-carrying element, every SSR render and the rocketstyle-collapse re-emit — the click set the signal to its source text plus "1". Fix at the point where a path declines to slice: the h() path slices attribute values it neither wraps nor hoists through the same `sliceExpr` (`sliceUnwrappedAttrValue` / `slice_unwrapped_attr_value`; a value that builds JSX is walked instead, see the JSX-slice entry above, #4797) and applies `sliceExpr`'s identifier edits — signal calls and prop-derived inlining — to unsliced expression children before walking them (`sliceUnsliced` / `slice_unsliced`, leaving nested JSX to its own emit); collapse re-emits through the same helpers. **Rule: when adding or auditing a rewriting pass, enumerate every emit path that can carry the expression (template, childless/void, component, spread, SSR h(), `ssrTemplate`, collapse, preserved holes) and assert on the emitted source parsed independently — byte equality between backends cannot see a skip they share.** A DOM element's spread argument had the same residual: the template path sliced it (`_applyProps`) and the h() path (self-closing, component child, every SSR render) left it verbatim, so `<div {...{ onClick: () => count.set(count + 1) }} />` wrote source text; now both slice it, with an exactly-bare signal property value under a named non-`on*`, non-`ref` key kept bare on a DOM element as a live accessor (an `on*` / `ref` value is the listener or ref itself, so a computed returning a handler must be read; `isBareDomSpreadValue` / `dom_spread_obj`; locked by `dom-spread-path-parity.test.ts`, `runtime-dom/src/tests/compiled-dom-spread-paths.test.tsx`). Prop-derived inlining had the same residual (template-path handlers only) until it was routed through the same two functions; `prop-derived-stateful-init.test.ts` locks it per path. Locks: `compiler/src/tests/nested-fn-autocall-paths.test.ts` (shape × path × mode, parsed emit, native byte-equality), the nested-function arm (`rnd4`) of the fuzz grammar, `runtime-dom/src/tests/compiled-nested-fn-autocall.test.tsx` (clicks compiled output from both backends).

---

### A guard decides on the string that is written.

A value reaches an attribute as text: convert once, decide on that text, write that text. `safeAttrText(tagName, name, value)` in `packages/core/core/src/url-guard.ts` (`@pyreon/core/internal`) returns the text or `null`, and every sink writes what it returns: `h()` and compiled output on both renderers, the `innerHTML` sanitizer, `@pyreon/head`, react-compat's resource hints, `<WebView>`'s reload and zero's `<Script>`. A sink that writes to an element uses `safeDomValue`, which also knows presence values and `TrustedScriptURL`. A refused URL means no attribute, on the first write and on an update, so one state gives one result on the server and in the browser. The compiler follows the same rule: a URL literal it cannot prove safe goes through the runtime guard in both emits (`_setAttr`, `_ssrAttrUrl`), never baked by one of them. A new sink uses the function and runs the table in `@pyreon/test-utils/url-guard-cases`. Locks: `runtime-dom/src/tests/url-guard.test.ts` (both renderers), `url-guard.browser.test.tsx`, `head/src/tests/url-guard-table.test.ts`, `compiler/src/tests/url-literal-guard.test.ts`.

---

### Apply an attribute refusal at every sink and derive it from the browser's vocabulary.

A prop reaches the DOM through several sinks: `setStaticProp` (h() path, including its foreign-namespace branch), `applyAttrProp`/`_setAttr` (compiled), `renderPropSkipped` (SSR), `_ssrAttrGen` (compiled SSR), and `@pyreon/head`'s own SSR serializer and client syncer. Refuse event-handler names (`onclick`, including SVG SMIL `onbegin`/`onend`/`onrepeat` and legacy `onmousewheel`/`onwebkit*`) and unsafe attribute names above the branch structure and above accessor resolution, because resolving a function-valued handler to build a string is itself the side effect. Refuse camelCase too: `setAttribute` lowercases names on HTML elements, so `onClick` becomes a live `onclick`. Names are read in any case (`ONLOAD` is `onload` to the HTML parser and to `setAttribute`). The rule goes by the FORM of the name, `on` + letters, except a few ordinary words (`once`, `online`), because the names differ per engine and per release; `on-click` and `on1` are data. Lowercase a name for the DOM with `lowerAttrName` (ASCII letters only, as HTML does), never `toLowerCase`. The compiler's own `/^on[A-Z]/` bail does not cover lowercase names. Single source: `packages/core/core/src/url-guard.ts` (`isEventHandlerAttr`, `UNSAFE_ATTR_NAME_RE`); head uses `packages/core/head/src/attr-guard.ts` (`headAttrText`, which also refuses attribute names that could inject extra attributes and `javascript:` URLs in `<link href>`/`<script src>`). `outerHTML` and `outerText` are refused at the same place by `isElementReplacingProp` (`@pyreon/core/internal`): they swap the element itself, so they cannot be props; `key in el` would otherwise assign them from a spread. When fixing one sink, enumerate every renderer (h(), compiled, SSR string and stream, any package with its own serializer). `event-handler-vocabulary.browser.test.tsx` enumerates the browser's own `on*` properties and fails on one the rule does not cover, and `event-handler-names.browser.test.tsx` runs every known name on every client path. happy-dom does not compile handler content attributes and disagrees on `'onClick' in el`, so liveness needs real Chromium. Locks: `runtime-dom/src/tests/setx-superset-differential.test.tsx`, `event-handler-attr.browser.test.tsx`, `event-handler-vocabulary.browser.test.tsx`, `head/src/tests/ssr-attr-guards.test.ts`.

---

### Take a tokenizer guard's separator set from the parser, including the empty case.

`SVG_SCRIPT_RE` only matched `on*=` after whitespace. Chromium's HTML tokenizer also accepts `/` and a closing quote with no separator (after a quoted attribute value it recovers into a new attribute name). The measured set is `[\s/"']`; `>` is inert because the tag has closed. `IMAGE_SRC_ATTRS` does not include `srcset`: a `srcset` value is a comma-separated candidate list and SVG data URIs contain commas. Reference: `packages/core/core/src/url-guard.ts`; lock `core/src/tests/svg-data-uri-separators.test.ts` (url-encoded and base64 payloads).

---

### The compiled template path must emit calls to the runtime's normalizers, not re-implement them.

The template `attrSetter` (`compiler/src/jsx.ts`, mirrored by `native/src/lib.rs:attr_setter`) and the runtime `applyProp` (`runtime-dom/src/props.ts`) must normalize values identically. The compiler emits `_setClass` (`applyClassProp`, uses `setAttribute('class', …)`), `_setStyle` (`applyStyleProp`: number→px, kebab-case, stale-key removal) and `_setAttr` (`applyAttrProp`: `null`/`undefined` → remove, boolean `aria-*` → `"true"`/`"false"`, boolean → presence, function → resolved). Without these, `class={[a(), 'b']}` rendered `"a,b"`, object styles became `[object Object]`, `aria-disabled={x ? 'true' : undefined}` rendered `"undefined"`, and an accessor held in a bare identifier stringified its source. Static literals still bake via `staticAttrToHtml`. A FUNCTION value is an accessor on every sink, as on the h() path: `_setClass`, `_setStyle` and `_setHtml` resolve it too (`cx(fn)` wrote `class=""`), and in static position a value that may be a function (anything but a literal, template, object/array literal, unary/binary operation, pure call, or a conditional of those) goes through a static twin that binds it live (`_setAttrStatic`, `_setClassStatic`, `_setHtmlStatic`, `_setPropStatic`, and `_setStyleOnce`'s function branch) — `title={f}` with `const f = () => size()` was set once (#5182). Locks: `runtime-dom/src/tests/named-accessor-attr.test.tsx` (each sink against the h() path). Alias injected imports of public names (`import { cx as _cx }`) so they cannot collide with the user's own import; `_`-prefixed internals need no alias. Test by mounting output of the real `transformJSX` — the oxc auto-runtime in primitives' browser configs goes through `h()` and masks template bugs. Locks: `runtime-dom/src/tests/compiler-integration.test.tsx`, `compiler/src/tests/native-equivalence.test.ts`, `runtime-server/src/tests/ssr.test.ts`.

---

### Decide property vs attribute by reflection and writability, not by name.

- `key in el` is true for getter-only IDL accessors, and framework code runs in strict mode, so `<input list="dl">` threw `Cannot set property list … which has only a getter`. `setStaticProp` now does `try { el[key] = value } catch { el.setAttribute(key, String(value)) }`; the attribute is the correct destination for `list`/`form`. This costs nothing on success, unlike a descriptor walk. A genuine setter exception (e.g. `valueAsNumber` on a text input) is also turned into an attribute write.
  - Non-reflecting properties (SSR markup and client mount then produce the same state from different HTML): `input.value/checked/indeterminate/selectionStart`, `textarea.value`, `select.value/selectedIndex`, `option.selected`, media `muted/volume/currentTime/playbackRate/srcObject`, `table.tHead`. `value` reflects on `option`/`button`/`progress`/`meter`/`li`/`data`/`param`/`output`. `input.files` is settable, not read-only.
  - `<video muted>` diverges in behaviour, not HTML (a hydrated page is muted, a client-navigated one is not). This matches React/Preact/Solid and is left as is; `defaultMuted` alone does not fix it. `hydration-parity-fuzz.test.tsx` compares `innerHTML`, so it cannot see this class.
  - SSR maps by tag, not by kebab-casing the name: input `defaultValue`/`defaultChecked` → `value`/`checked`, textarea `defaultValue` → text content, media `defaultMuted` → `muted`; property-only props (`indeterminate`, `currentTime`, `playbackRate`, `volume`, `srcObject`) serialize nothing. Both compiler backends bail textarea `defaultValue` and skip the lowercase property-only names. Code: `runtime-server/src/index.ts:renderProp` (`PROPERTY_ONLY_PROPS`). Locks: `runtime-dom/src/tests/ssr-non-reflecting-props.test.tsx`, the differential block in `ssr-template-differential.test.tsx`.
  - Locks: `runtime-dom/src/tests/readonly-idl-prop.test.ts` + `.browser.test.tsx`; the parity fuzzer generates value-bearing controls behind the exported `KNOWN_ATTR_PARITY_DIVERGENCES` mask (only `input.value`/`textarea.value`/`select.value`). That fuzzer builds with `h()`, so it covers the runtime path only.

---

### [FIXED, 2026-12] One table for how an attribute is written (#5440, #5441, #5443).

Five writers put an attribute in the page: `h()`, `_setAttr`, the template bake of the compiler, the server's `renderProp` and the server bake. Each had its own idea of `aria-*`, and none knew `draggable`, `spellcheck` and the other attributes that take the words `true` and `false`, so one JSX line gave up to three results.
  - The rule is in `packages/core/core/src/attributes.ts`: `booleanAttr` (the word, or presence), `WORD_ATTR_RE`, `renamedAttr` (`httpEquiv`, `ariaLabel`), `SVG_CASED_ATTRS`, `SVG_LOWERED_ATTR_RE`, `PROPERTY_ONLY_PROPS`. A new writer calls it. The two compiler backends hold the names of `WORD_ATTR_RE`, compared in `compiler/src/tests/attribute-table-identity.test.ts`.
  - Every app carries what the client uses of it, so that is a pattern and not a table. The server has the parser's table of camelCase SVG names; the client has the short list of the others. A new SVG name in the JSX types goes into one of the two: `test-utils/src/tests/jsx-attribute-names.types.test.ts` names it when it is in neither.
  - A DOM property is not the attribute. `el.translate = 'no'` sets `yes` (a boolean property, a non-empty text is true), `img.width = '100%'` sets 0, `el.disabled = ''` removes the attribute, `progress.value = undefined` throws. `setStaticProp` therefore writes a TEXT as the attribute where the property is a boolean or a number (`losesText`), and `_setProp` in templates goes through it. A custom element has the same inherited properties, so `key in el` alone does not mean that its class defined one (`isGlobalAttr`).
  - Test an attribute rule with the whole standard, not with examples: `runtime-dom/src/tests/_attribute-table.ts` runs every attribute of HTML and SVG with every kind of value through all writers and compares each with one expected text. Put the element in a parent there: the compiler makes no template of a lone element without children, so `<progress value={v} />` alone tests `h()` twice.

---

### `_applyProps` (the compiled spread sink) must be a superset of `applyProps`.

`applyProps` skips `ref`, and `mountElement`/`hydrateElement` wire it themselves, so a `ref` inside `<div {...props}>` was dropped on the compiled path. The exported `_applyProps` is `applyPropsWithRef` (applies props and wires the spread's `ref`); internal mount/hydrate code calls the unexported `applyProps` so refs never double-fire. The compiler captures the returned cleanup: `const __dN = _applyProps(__root, props, 1)`. A call spread is never a template: `_liveSpread` builds the element and its `ref` owns the one `bindSpread` binding, which disposes each pass's cleanup before the next and at unmount (`renderEffect` has no `onCleanup` window). Any runtime helper returning a cleanup must have it captured by the bind function. Reference: `runtime-dom/src/props.ts` (`applyPropsWithRef`, `bindSpread`); locks `runtime-dom/src/tests/ref-in-dom-spread.test.tsx` + `.browser.test.tsx`, `compiler/src/tests/jsx.test.ts`.

---

### HTML-string DOM construction is SVG- and MathML-blind unless the string is rooted at `<svg>` / `<math>`.

`template.innerHTML` parses a bare `<g>`/`<path>`/`<rect>` root in the HTML namespace, producing inert `HTMLUnknownElement`s, and a bare `<mi>`/`<mrow>` root the same way (#5279: a component rooted at `<mi>`, used as an `ErrorBoundary` fallback under `<math>`, hydrated into an XHTML `<mi>` on every runtime). `_tplNs` (`runtime-dom/src/template-ns.ts`) parses a string carrying flag 2 inside an `<svg>` wrapper and one carrying flag 4 inside a `<math>` wrapper, and moves the children into the cached template; the compiler calls it instead of `_tpl` and sets the flag from the root tag (`SVG_ROOT_TAGS` / `MATHML_ROOT_TAGS` in `compiler/src/jsx.ts`, `is_svg_root_tag` / `is_mathml_root_tag` in `native/src/lib.rs`), so the tag tables never ship to the client. It also calls it, with flag 16, when an expression or a component stands in an `<svg>` / `<math>` of the template (`mountsInForeign` / `mounts_in_foreign`): what is mounted there has to know the namespace it goes into. An app without such a template does not carry `template-ns.ts`, so only `index.ts` may import it. `_tpl` makes HTML, and throws for one of these flags: output of an older compiler would be HTML without a word. Any new flagless parse of a template string (a baked `_cond` arm is one) must refuse a foreign root. Inside the wrapper the parser also MOVES content: an HTML "breakout" tag (`div`, `span`, `p`, …) under a non-integration SVG/MathML element ends foreign content and lands after the wrapper, where it is dropped, and an `<annotation-xml>` whose `encoding` is an expression has no encoding in the string, so its HTML child breaks out too (the #5296 review found a flag-4 `<annotation-xml encoding={enc}>` root losing its `<span>`, which main and `h()` kept). The compiler keeps such an element on the h() path (`foreignChildrenBreakOut` / `foreign_children_break_out`, `BREAKOUT_TAGS` / `is_breakout_tag`), and the runtime warns in development when a parse leaves nodes after the wrapper or after a literal `<svg>` / `<math>` root. A root tag HTML shares with SVG (`SHARED_TAGS`: `a`, `font`, `script`, `style`, `title`) cannot be decided from the tag: an SVG tooltip component rooted at `<title>` inside `<circle>` mounted an HTML `<title>` (no tooltip) and hydration reported `tag: title` and remounted it (#5285). The JSX around it does not decide either: `<button><Icon><title>Close</title></Icon></button>` with `Icon` rendering `<svg>` looks like HTML from the `<button>`, and the server's parse makes it SVG (#5326 review). So the compiler does NOT guess, neither from the parent JSX nor from the content (`<a><text>` is still HTML under a `<div>`): it emits flag 64 (`TPL_PLACED`), and `_tplNs` builds it in the namespace of the parent that is being mounted into (`_intoNs` in `runtime-dom/src/child-ns.ts`). A template is built inside the setup, before it is inserted, so an answer at the insertion comes too late: a lazy item that waited for it read its values, refs and hooks outside the setup (the second #5326 review). The variable behind it (`_into`) is `null` for certain HTML, and then nobody writes it: writing it in every component cost 2-3% of a mount. It leaves `null` where foreign content begins (an `<svg>` / `<math>` element, a template that contains one, a mount, portal or async result whose parent is in one: `_rootAt`). From there everything that calls code which returns content says where that content goes, with `_call` / `_inParent` / `_enter`, and puts the old parent back in a `finally`; an effect keeps `_at(parent)` from its creation for its later runs: a component, a child accessor, a pass of a `<For>` or keyed list (once for all its rows), a `<TransitionGroup>` item, an arm of `_cond`, and the same places in hydration. A late element gets the parent as an argument (`_take(item, parent)`). New code that calls such a function must do the same. A fragment that holds content off the screen names its parent in `_home`. A component called as a function and kept in a variable (`const l = Label()`) is built for the wrong parent, and the development build warns. The template cache is keyed by namespace as well as string (`_tplCache` for plain HTML, `_tplForeign` for the rest), so one component built under HTML and under SVG gets two parses. The one static exception is content the parser would move out of foreign content (`<a><span>`: the template count refuses it when taken as if the root were in SVG content): no foreign placement can hold it, so it is HTML. An earlier version kept undecidable roots on the h() path, which cost every link component (zero's `Link`, eight files in the repo) its template and 17–21% per mount; do not reintroduce an `h()` bail for an unknown root. Inside one template a shared tag keeps its parent's context (`childrenForeign`), so `<svg><a><span>` is a breakout like `<g><span>` (#5285: the span was dropped with no warning), and `_tpl` also runs the dev spill check after a flagless parse whose root is a literal `<svg>` / `<math>`. SVG `className` is a read-only `SVGAnimatedString`, so assigning it throws; the compiler emits `_setClass` (via `setAttribute`) in both backends. happy-dom implements neither behaviour, and `locator('svg path')` matches HTML-namespaced paths too. Assert `instanceof SVGPathElement`, `namespaceURI === 'http://www.w3.org/2000/svg'` and `getTotalLength() > 0` in real Chromium. Locks: `runtime-dom/src/tests/tpl-svg-namespace.browser.test.tsx`, `tpl-svg-shared-root.browser.test.tsx` (real compiler, CSR and hydration: placed roots under SVG and HTML parents, children passed to an SVG / `<foreignObject>` component, keyed rows after reorder, `<Show>` re-show, late and detached-parent mounts, one component under both parents, `<svg><a><span>`, the dev spill warning) with its server markup locked by `tpl-svg-shared-root-ssr.test.tsx`, `tpl-mathml-root.browser.test.tsx` (real compiler: roots, integration points, keyed and `<For>` rows, `<Show>` re-show, ErrorBoundary and Suspense fallbacks, hydration, breakout children and the dynamic-encoding `<annotation-xml>`, the dev warning; `h()` parity; #5285 as `it.fails`), `compiler/src/tests/tpl-svg-root-flag.test.ts`, `tpl-mathml-root-flag.test.ts`, `tpl-svg-shared-root.test.ts`, `compiler-integration.test.tsx`, `e2e/app-showcase-flow.spec.ts`.

---

### Matching a DOM element to a tag with `tagName.toLowerCase()`.

The HTML parser case-adjusts SVG element names (`linearGradient`, `clipPath`, `foreignObject`, `textPath`, `feGaussianBlur` and the rest of the spec's list), so a lowercased SVG tag never equals the vnode type that produced it, and every such element was reported as a hydration mismatch and re-mounted. Compare `el.localName === tag`: it is the lowercase name for HTML elements and the case-preserved name for SVG and MathML. Compare two DOM elements by `tagName` on both sides. Applies to `hydrateElement` and the row-plan replay (`hydration-plan.ts`). Locks: `runtime-dom/src/tests/hydrate-svg-camelcase.browser.test.tsx` (all 37 adjusted names, the h() path, compiled `_tpl`, `<For>` row replay), `hydrate-svg-camelcase.test.tsx` (real compiler and SSR).

---

### A per-file gate cannot see cross-file collisions; add a cheap separate check.

`@pyreon/native-runtime-kotlin` verifies each file alone against stubs (`verify-kotlin.ts --service=X`), but examples compile `runtime-kotlin` and `router-kotlin` as one Gradle module, where duplicate top-level names fail with `Redeclaration:`. `packages/native/runtime-kotlin/scripts/check-duplicate-declarations.ts` scans every top-level `package::name` across both source roots. It runs unconditionally (outside the `kotlinc` guard and the CI-skip branch), keys functions on name + parameter list so overloads pass, and fails on an empty scan or missing root. A whole-source-set compile is not used because the per-module stubs deliberately disagree. Lock: `packages/internals/test-utils/src/tests/check-duplicate-declarations.test.ts`. Second instance, in the EMITTER: PMTC wrote `PyreonSchemaError` / `PyreonParseResult` into every schema-bearing file, so two such files passed every per-file gate and failed together in one target. Shared emitted types belong in the runtime, declared once (`private` is no escape — the emitted public `parse`/`safeParse` signatures name them). `validateSwiftFilesWithStubs` / `validateKotlinFiles` compile several emitted files as one module; lock: `packages/native/compiler/src/tests/multi-module-compile.test.ts`.

---

### A persistence API must not default to in-memory storage.

`useDatabase()` and `useStorage()` on native persist by default; an in-memory default silently loses data on relaunch. Rules:
  - Test persistence by constructing a second backend over the same directory, which is what a relaunch is. A facade round-trip, or an Android activity recreation (the process survives), proves nothing.
  - A real default replaces only the unconfigured backend. An app that installs its own backend (Room, an encrypted store) in `Application.onCreate` keeps it. Test the install policy in both directions.
  - A write answers whether it is saved. A backend that cannot write its file keeps the old file, answers `false`, and writes the change with the next one. A file that is there and cannot be read is not an empty store: nothing is written over it.
  - Handles over one file share what they know of it (`FileDatabaseBackend`, one `Known` per directory). Each component has a handle of its own, and with a copy each the second one writes the records of the first away.
  - Keep persistence logic and install policy in dependency-free files so `packages/native/runtime-kotlin/scripts/run-kotlin-tests.ts` executes them (it only runs modules importing no `androidx.*`/`android.*`/`kotlinx.*`). The JSON codec is hand-written because CI compiles against minimal stubs, where a stubbed JSON library would make assertions vacuous.
  - Reference: `packages/fundamentals/hooks/native/swift/PyreonDatabase.swift` (`FileDatabaseBackend`), `packages/fundamentals/hooks/native/kotlin/com/pyreon/runtime/PyreonDatabase.kt`, `packages/native/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonStorageBackends.kt`.

---

### A JSON array spread is a fragment, not one encoded element.

Native WebView payload lowering must flatten spread fragments and insert commas after discarding empty fragments; emitting `encode(xs)` as one array slot silently sends `[[1,2],9]` instead of `[1,2,9]`. Preserve this rule inside nested heterogeneous payloads. Swift fragment construction uses a typed local to avoid exponential inference of nested string interpolations. Lock: `native/compiler/src/tests/webview-json-spread-parity.test.ts` executes emitted expressions for empty, singleton and multi-element operands on both toolchains.

---

### An absent cooked tagged-template value does not mean empty text.

CSS escapes such as `\2014` can leave JavaScript template quasis without a cooked value while their raw text remains intact. Native styled-template extraction falls back to raw text so one CSS escape cannot erase sibling declarations or interpolations. Lock: `native/compiler/src/tests/cov-parse-a-styled-css.test.ts`.

---

### An object literal PMTC cannot type must warn, not fall back to a tuple.

Struct synthesis needs a type for every field. A tuple fallback is invalid Kotlin (named arguments with no constructor) and, on Swift, a non-`Codable` labelled tuple that compiles and encodes wrong bytes — or, with ONE field or a `nil` field, does not compile at all (`untypeableLiteralConsequence` words each case; say only what swiftc confirms). Shapes that defeat synthesis: an empty array field (`{ nodes, edges: [] }`), a lone empty array, a `null`/`undefined` field, a nested empty array, a mixed-type array, an array of arrays, and a field whose inferred type is a declared struct / class (refused, and named with its type). The emitters warn at the bail site (`warnUntypeableObjectLiteral`, reason from `expr-utils.ts:untypeableFieldReason`). Whether a field is untypeable is decided by running the synthesis on a scratch registry, never by matching shapes: the shape rules missed a conditional field (`flag ? ['a'] : ['b']`, #4956), so its tuple fallback was silent, and they flagged every array field as a cause even when it was typeable. A conditional field has its branches' shared type (an untyped `[]` branch takes the other's). The WARNING obeys the same rule: a rejected field no rule explains still gets a generic cause, so untypeable ⇒ named by construction; a warning is kept only when its tuple survives into the final emit (a plugin may discard the literal it declined), searched by the LABEL the target writes (`untypeableTupleLabel`: `swiftIdent` on Swift, so `'my-row'` is `myRow`), never the source name. Identical warnings are one line, in first-seen order (`compiler.ts`). The remedy is an annotated declaration (`signal<Shape>({…})`, `const x: Shape = {…}`), which lowers to a real struct on both targets. An object/array literal passed to `<WebView data={…}>` is JSON, not a model: it lowers to compile-time JSON with runtime parts interpolated (`buildJsonLiteralParts`); a non-literal keeps `encode(expr)`. A warning count is not a compile; `scripts/check-native-coverage.ts` webview-host entries carry snippets with real payload shapes so the compile pass exercises them.

---

### A recognizer with a nominal target type must warn on its own fall-through.

PMTC lowers `db.insert(collection, { id, fields: {…} })` to a `PyreonRecord`. A flat literal like `{ id, description, amount }` falls through to generic struct synthesis, which succeeds (every field is typeable) and produces `__Obj0`. Swift and Kotlin are nominally typed, so the call fails to compile on both targets while `warnUntypeableObjectLiteral` stays silent. "No struct could be synthesized" and "the synthesized struct is not the required type" are separate failure classes. Reference: `warnDatabaseInsertShape` in `emit-swift.ts` and `emit-kotlin.ts`; lock `native/compiler/src/tests/native-database-insert-record.test.ts`.

---

### Key a Compose `pointerInput` block on every composition value it reads.

`pointerInput(Unit)` starts its coroutine once, so plain `val`s recomputed on recomposition (spec, range, layouts) stay at their first values. Key the block on them (`pointerInput(pyreonSpec, pyreonZoom)`) or read them through `rememberUpdatedState`; only delegated state (`var x by remember { mutableStateOf(…) }`) reads live from an unkeyed block. SwiftUI re-binds `let`s on each body evaluation, so iOS does not have this bug. Inside a drag, read `positionChange()` before `consume()` — consuming first makes the delta zero. In device tests, assert the state a gesture changes (lower `onZoom` to text) before asserting a downstream tap, so a failure names the broken half. Reference: `emit-kotlin.ts` (plot host `tapKeys`, navigator/brush `awaitEachGesture` drags); locks `native/compiler/src/tests/chart-hosts.test.ts` and the `native-tasks` device tests (`stats-zoom`).

---

### A nesting-hazard check must walk the whole subtree.

A `<For>` lowers to a Compose `LazyColumn`, which throws at measure time ("measured with an infinity maximum height") anywhere under `Column(Modifier.verticalScroll())`, not only as a direct child. `<Scroll><Stack><Text/><For/></Stack></Scroll>` is the ordinary case. A nested lazy-only `<Scroll><For/></Scroll>` is unwrapped by the `lazyOnly` fast path into a bare LazyColumn and still crashes; only a nested mixed `<Scroll>` keeps its own modifier and is a real boundary. A nested `<Stack>` with no `<For>` must stay silent. Reference: `emit-kotlin.ts:containsLazyListDeep`; lock `native/compiler/src/tests/native-scroll-lazy-nesting.test.ts`.

---

### A one-statement-block fast path must exclude non-expression statements.

`() => { count.set(1) }` collapses correctly. `() => { flow.config.reducedMotion = false }` is an assignment, which `parseExpr` rejects, so the handler emitted empty on both targets. Key such fast paths on what the target form can hold, not on statement count. Lock: `native/compiler/src/tests/native-single-assignment-handler.test.ts`.

---

### Sanitise an identifier derived from a user string once, at the parse boundary.

Store ids like `'native-flow-probe'` became `PyreonStore_native-flow-probe`, which neither compiler accepts. `parse.ts` normalises the id with `replace(/[^A-Za-z0-9_]/g, '_')` where it enters the IR, which covers every emit site. Lock: `native/compiler/src/tests/native-store-id-identifier.test.ts`.

---

### Renderer parity needs pixel and frame assertions, not only existence and label checks.

Three flow-renderer divergences passed every compile gate:
  - SwiftUI `.preferredColorScheme(.dark)` propagates to the whole window. Scope dark mode with `.environment(\.colorScheme, …)` on the subtree and paint from an explicit palette. The compiler re-applies the mode over `<Panel>` overlays stacked beside the canvas.
  - The Compose root `Box` must `fillMaxSize()`, matching the web's `.pyreon-flow { width: 100%; height: 100% }`; otherwise the canvas wraps to its content.
  - Compose edge labels must be centred on the label point (web `translate(-50%, -50%)`, Swift `.position`), or the label background hides the target-end marker.
  - Per target, assert at least one painted colour count in a real screenshot and one frame relation. Check what else a scoped modifier (`preferredColorScheme`, `MaterialTheme`) reaches.

---

### Native renderers must lay out in density-independent units.

The Compose flow view once measured in raw px, so a 150-unit node was tiny on a 420dpi phone and 48dp resizer hit boxes covered the node (Compose delivers taps to the topmost sibling). Convert at the view boundary: offsets `graph × density`, sizes `graph.dp`, drag deltas `/ density`, and scale the edge/background/minimap canvases by `density`; keep the engine in graph units. Related Compose behaviour:
  - `detectDragGestures`' first delta excludes touch slop, so summing deltas ends one slop short. Track `change.position`.
  - A pinch detector on a background sibling never sees a pinch starting over content. Observe two-pointer gestures on the container in `PointerEventPass.Initial`.
  - A node that also handles double-tap resolves a single tap after the double-tap timeout. Tests must wait for the selection.

---

### Convert a dp constant to px before mixing it with zoom-scaled flow units.

A 48dp touch floor written as `48.0 / zoom` and sized with `with(density) { hitSize.toFloat().toDp() }` treats the value as px: correct at mdpi, 18dp at 420dpi. Use `with(density) { 48.dp.toPx() } / zoom` so the layer's zoom scale restores 48dp on screen. A device assertion that passes on one density profile is not proof.

---

### Give a native WebView an explicit size.

`AndroidView` gives `WebView` WRAP_CONTENT params, so the viewport sizes to content and a hosted `height: 100%` page gets `clientHeight = 0`. A Compose `defaultMinSize` does not reach the View (AndroidView measures exactly only when min == max). Use `MATCH_PARENT` in the factory and an exact default height of 150 (the web `<iframe>` fallback) when nothing upstream sizes the host; iOS gets the same default as `idealHeight`. Semantics sizes and `performTouchInput { center }` describe the visible, clipped part, so inspect the page itself via WebView DevTools (`adb forward … localabstract:webview_devtools_remote_<pid>`). Reference: `packages/core/primitives/native/kotlin-webview-host/com/pyreon/runtime/PyreonWebView.kt`.

---

### Call `performScrollTo()` before interacting with a node on a scrollable Compose page.

A `<Scroll>` page lowers to a `verticalScroll` Column that keeps every child composed, so `assertTextEquals` reads nodes past the fold while `performClick` on them silently does nothing (the tap is injected at off-screen coordinates). On iOS the equivalent failure is loud (`kAXScrollToVisibleAction`) and `<Scroll>` alone fixes it. An assertion whose expected value equals the default cannot tell you the click landed.

---

### Do not spread an optional object in a file that crosses to native.

`{ a: "x", ...o }` with `o: Opts | undefined` is legal TypeScript, but the Swift emit (`var c = o; c.a = "x"`) and the Kotlin emit (`o.copy(a = "x")`) do not compile. Build the object field by field (`upColor: options?.upColor ?? theme.positive`). The emitters warn by name (`expr-utils.ts:isNullableType`/`optionalSpreadWarning`) and leave the emit unchanged, because the defaults for unnamed fields are not knowable there. `{}` warns separately. Lock: `native/compiler/src/tests/optional-spread-warns.test.ts` (non-optional spreads stay silent).

---

### Kotlin validation stubs mask androidx symbols the real Gradle build cannot resolve.

The `validate-kotlin` loop concatenates `kotlin-stubs.ts` into the compiled file, so any stubbed symbol resolves with or without an `import`. The real build (`packages/native/cli` → `gradle assembleDebug`) has no stubs. `androidx.compose.ui.*` is a single-package star import and does not cover sub-packages (`androidx.compose.ui.graphics.Color`, `androidx.compose.foundation.shape.RoundedCornerShape`, …).
  - Every emitted androidx symbol outside the unconditional star imports needs an arm in `packages/native/cli/src/build.ts:conditionalKotlinImports`, keyed on its emitted text, added in the same change. Locks: `cli/src/tests/build.test.ts` and `build-import-arms-and-scanners.test.ts`.
  - A stub must mirror the real library's surface exactly. A superset stub masks errors: `<Heading>` once emitted Material 3 `headlineLarge` against the Material 2 base. `emit-kotlin.ts:HEADING_TYPOGRAPHY` uses M2 names (`h4`/`h5`/`h6`/`subtitle1`/`body1`/`body2`), and `kotlin-stubs.ts` lists exactly the M2 `Typography` members (`h1`–`h6`, `subtitle1/2`, `body1/2`, `button`, `caption`, `overline`).
  - Treat a validate-green, device-red Kotlin failure as this class by default.

---

### `RememberObserver` is delivered only to the object `remember` RETURNS.

The Compose emit writes `remember { PyreonSafeArea(AndroidSafeAreaProbe(ctx)) }`, so Compose notifies the `PyreonSafeArea`, never the probe inside it: a probe implementing `RememberObserver` to (un)register a platform listener has `onRemembered` called NEVER, and stays invisible because reads are read-through. Put lifecycle-bearing state on the class the emit remembers (the hook state classes `PyreonWakeLock`/`PyreonAudioRecorder`/`PyreonSpeech`/`PyreonDeviceMotion`/`PyreonBluetooth` implement it and stop/release their engine, so a recording, scan, sensor or wake lock does not outlive its screen — the iOS twin gets this from `deinit`), or have the inner object attach lazily from its own reads and hang cleanup on the platform object it observes (`AndroidSafeAreaProbe`/`AndroidOrientationProbe` watch the window's view tree). Device-proven by the counter instrumented tests (rotation flips the orientation text; a wake lock sets `FLAG_KEEP_SCREEN_ON`).

---

### Every tag in an enumerated family must be claimed by exactly one table.

Put a new member in the decline table by default, never in no table. `isChartHostTag` once missed `MapChart`, so it fell through to the generic component emit and produced a symbol that exists on no target. Check a per-class policy against each member's actual capability: a "tooltip lowers everywhere" policy was false for Parallel, and rich-hit `onSelect` vanished on hosts whose tap matched only `selectindex`. Reference: `packages/native/compiler/src/chart-hosts.ts` (`UNLOWERED_CHART_HOSTS`, `chartChromeUnlowered`, `chartRichSelectWarning`); lock `native/compiler/src/tests/chart-native-parity.test.ts`.

---

### A lowering is only shipped if an app can import it and use it.

PMTC dispatches on tag names, so an emit test with a bare tag proves the lowering, not its reach. `<Transition>`/`<TransitionGroup>` lowered on both targets but were exported only from `@pyreon/runtime-dom`, which native flags web-only. They are now exported from `@pyreon/primitives` (`packages/core/primitives/src/web/{Transition,TransitionGroup}.tsx`, `types/animation.ts`). Rules:
  - Test the import path a real app writes, and assert it emits zero warnings.
  - Guidance that claims a capability must name the import, not the tag, and its test must assert the package's own rationale (the blanket web-only suffix already mentions `@pyreon/primitives`).
  - A lowering whose only in-tree use is a declaration is unmeasured. String-literal union aliases lower to enums, and the comparison emit once rewrote literals only for enum-typed signal reads; parameters, struct fields and left-hand literals emitted `p == "top"`, which fails on both targets. The two-tier detection (`enumTypeOfExpr` in both emitters) now covers every operand shape. An enum name that never reappears in generated output means the use path is unexercised.
  - Known limitation: the inference ctx's struct table is built per component, so a file of top-level helpers (such as a generated engine) types member reads as `unknown`. Seeding a file-scope ctx is not free — it changes which Int×Double coercions fire.
  - Locks: `primitives/src/tests/transition.test.tsx`, `native/compiler/src/tests/native-transition-primitives-import.test.ts` (emit byte-identical to the bare-tag form), `native/compiler/src/tests/enum-comparison-lowering.test.ts`.

---

### Support every spelling of an idiom, not just the one in front of you.

`<Text>{() => shout()}</Text>` was unwrapped, but `<Text>{shout}</Text>` with `const shout = () => …` emitted the function: a Swift warning with garbage output, a Kotlin error (`function invocation 'shout()' expected`). Enumerate inline vs named, called vs referenced, literal vs const-bound. Scope the rewrite to child/text position and zero arity; a bare reference in prop position (`onPress={handler}`) must stay a reference. A shape that only warns on swiftc is invisible to a `-typecheck` gate, so treat a Swift warning as a failure when the Kotlin twin errors. Reference: `emit-swift.ts:_zeroArgFnNames`/`resolveAccessorChild` and the `emit-kotlin.ts` mirror; lock `native/compiler/src/tests/native-text-bare-fn-accessor.test.ts`.

---

### Keep the half of an operator that changes its value.

The parser kept `++` / `--` and dropped ESTree's `prefix` flag, so `++i` was emitted as `i++`: it compiled on both targets and `const b = ++i` read the old value (#5287). When an AST node carries a flag that changes the value (prefix, optional, computed, delegate), the IR either carries it or the construct is refused. The Swift value form is a closure call and is always parenthesized, because a leading brace in a statement condition (`while { … }() < n {`) is read as the body. Lock: `native/compiler/src/tests/native-update-prefix.test.ts` (executed on both targets).

---

### A type annotation must not override evidence in the initializer.

A TS `number` has no Int/Double distinction; default to Int only when nothing else is known. `signal<{ id: number; price: number }[]>([{ id: 1, price: 2.5 }])` must yield `price: Double`. An inline object type has no `StructIR` at parse time, so every pass that resolves element types must handle both named and anonymous shapes (`parse.ts`: `refineStructFloatsFromInitializers`, `refineInlineObjectFloats`, `refineReduceSeedFloats`). Swift `reduce(0, …)` coerces the literal to Double while Kotlin `fold(0, …)` binds Int, so only a both-toolchain gate sees ordering mistakes. Lock: `native/compiler/src/tests/native-inline-object-float-fields.test.ts` (annotated and bare spellings emit identically).

---

### Widen every spelling of a float accumulator.

A fractional value accumulated into an integer-seeded binding appears as a signal (`widenFloatSignals`), a `reduce` seed (`refineReduceSeedFloats`) and a local (`let acc = 0; for (…) acc += it.price`, `widenFloatLocals` in `infer-type.ts`). `0.0` is `Number.isInteger`, so a user cannot spell a Double seed. When you add an IR marker (the literal `float` flag), make every consumer read it; `inferType` must honour `expr.float` or the emitted return type stays `Int`. Lock: `native/compiler/src/tests/native-accumulator-float-seed.test.ts`. Every such pass must also be able to SEE the evidence wherever it is declared: each built its own inference context without `moduleConsts`, so a file-scope `const RATE = 0.5` was never fractional and the same source failed with the const one line above the component. Derive a pass's context from one factory (`componentCtx` in `parse.ts`) and never hand-copy a context's fields (`inferReturnType` dropped three). Lock: `native-module-const-float-widening.test.ts`. The same applies to a CLOSURE'S declared parameter types: the signal-widening visitor walked arrows generically and ignored `paramTypes`, so `<Gesture onPan={(e) => x.set(e.dx)}>` left `x` an Int receiving a Double on both targets while the emit's own closure binding typed `e` correctly. A pass that descends into an arrow must scope its typed parameters over the body (and let an untyped one shadow an outer binding). An event payload the author cannot annotate is stamped by the PARSER (`typeGestureHandlerParams`, `gesture-events.ts`) so every consumer sees it. Lock: `native-gesture.test.ts`.

---

### When a JS contract is wider than the native one, narrow it explicitly.

A JS comparator returns any number and only its sign matters; Kotlin `Comparator.compare` must return `Int`, so `sort((a, b) => a.price - b.price)` failed on Android. The Kotlin `case 'sort'` in `emit-kotlin.ts` narrows only when the body infers as float, so Int comparators emit unchanged and non-numeric bodies are untouched. Swift converts to the `Bool` `sorted(by:)` wants and compiles either way; passing on one target is no evidence about the other. Lock: `native/compiler/src/tests/native-kotlin-double-comparator.test.ts`.

---

### Declining to lower a shape must be observable.

An unmapped method falls through to a verbatim emit, which can fail on one target and silently mean something else on the other. JS `replace(string, string)` replaces the first match only: it lowers to Kotlin `replaceFirst` and to a Swift IIFE over `replacingOccurrences(of:with:options:range:)` bounded to `range(of:)`, evaluating the receiver once. If no faithful mapping exists, emit a named warning plus a safe fallback (as regex literals do). When a method lowers, also add it to the string return-type table in `infer-type.ts` (`replaceAll` and `repeat` were missing, so wrapping helpers returned Void). Lock: `native/compiler/src/tests/native-string-replace-first.test.ts` (string-shape assertions cover the target that compiles the wrong function).

---

### Build runtime URLs at runtime when the web does.

An `@pyreon/http` endpoint with a runtime path param (`getUser.query({ params: { id: props.userId } })`) lowers to native string interpolation plus a runtime encoder (`parse.ts:resolveEndpointParts`, `allowRuntimeParams`; `PyreonURL` in both runtimes). A diagnostic describing the compiler's limitation rather than the user's mistake is a design question. Rules:
  - `useQuery` lowers to a harness keyed on the query key, so it re-fetches when the value changes. `useFetch` lowers to a one-shot task, so it keeps bailing, and the warning names `useQuery`.
  - The runtime value must reach the cache key as well as the URL, or every id shares one cache entry.
  - The native encoders must match `encodeURIComponent(String(value))`. `native-url-encoder-parity.test.ts` extracts them verbatim from the runtime source, compiles with the real toolchains and compares byte for byte. Wrong primitives that compile: Kotlin `URLEncoder.encode` (space → `+`), Swift `.urlPathAllowed` (allows `/&+=`), `CharacterSet.alphanumerics` (passes non-ASCII letters).
  - Lock: `native/compiler/src/tests/native-runtime-path-params.test.ts`.

---

### Ask a request source only for what the caller uses.

`ctx.requests.resolve` refuses a client with middleware unless the caller declares it applies it (`middleware: true`), because a send without the bearer token is wrong. A caller that only reads the request's method and URL sends nothing, so that refusal dropped work that had nothing to do with it: `endpoint.mutation({ invalidates: [list] })` was ignored on iOS and Android for every client with `use: [...]`. Pass `identityOnly: true` for such a read (`invalidationRoots` in `query/src/native-plugin/mutation.ts`); never `middleware: true` with the result thrown away, which lowers the token expression at a site that does not use it. Lock: `native/compiler/src/tests/native-http-middleware.test.ts`.

---

### A coverage exclusion that points at another environment needs a gate in that environment.

The charts node config excludes the canvas hosts as covered in real Chromium. `packages/fundamentals/charts/vitest.browser.config.ts` collects coverage over exactly that exclusion list with measured, ratcheting thresholds; keep the two lists in sync. When many components share a host, drive every one through the whole host surface in one parameterised spec (`src/engine/host-sweep.browser.test.tsx`: paint, a11y, tooltip hit/miss/leave, click and keyboard select, export), so a host that forgets a hook fails by name. Before a real-pointer Playwright interaction, call `scrollIntoViewIfNeeded()`.

---

### Chart engine files are Swift and Kotlin source with TypeScript spelling.

Files in `ENGINE_FILES` pass `tsc` and the web suite but must also compile through `native/compiler/src/tests/native-chart-engine-generated.test.ts` (real swiftc + kotlinc). Run it locally and fix at the idiom level, never with `// native: skip`. Rules:
  - A named string-literal union alias lowers to an enum, so `cfg.xLabels ?? 'auto'` does not compile. Write literal unions inline in engine fields; keep named aliases in the web props layer.
  - `Math.ceil`/`Math.floor` return Double on both targets. Walk the ratio or bin edges with a bounded count loop (`ceilRatio`, `countToDouble`).
  - A typed empty-array `let` lowers to a Kotlin `val`; initialise in one expression instead of reassigning.
  - A Swift subscript is never optional, so `arr[i] ?? d` is dead code. Bounds-check (`i < arr.length ? arr[i]! : d`). Coalesce an optional before comparing it (`v > 0.0` on `Double | undefined` is an error).
  - Reference: `packages/fundamentals/charts/src/engine/{layout,render,stack,bin}.ts`.

---

### Verify published state fully; retry only transient publish errors.

Sentinel sampling reported `OK` while six native packages lagged a release by a month. Rules:
  - `scripts/check-published-state.ts` compares every published package against npm (`classifyLag`).
  - `scripts/publish-retry.ts` retries only 5xx and dropped sockets; E422 provenance-verification errors are deterministic and must not be retried. It never retries a 404 (no Trusted Publisher), a 403, or the cannot-publish-over conflict (which is success).
  - `release.yml` `resume-detect`/`resume-publish` re-run publishing for a lagging version, built from the release tag, never from main.
  - Locks: `packages/internals/test-utils/src/tests/check-published-state.test.ts`, `publish-retry.test.ts`.

---

### A gate's input set is a claim; scan everything it governs.

`scripts/check-ci-job-timeouts.ts` checks every job in every workflow, because jobs without `timeout-minutes` run on GitHub's 6-hour default and a hung one holds a runner slot. The parser skips `on:` sub-keys (`push:`, `schedule:`) and accepts a `${{ … }}` expression as a declared budget. Lock: `packages/internals/test-utils/src/tests/check-ci-job-timeouts.test.ts`.

---

### Normalize a platform difference only through a signal the platform actually gives you.

A web `WakeLockSentinel` is released when the document hides and is not reacquired; native `isIdleTimerDisabled`/`FLAG_KEEP_SCREEN_ON` survive backgrounding. `useWakeLock`'s web arm re-acquires on `visibilitychange` unless the caller released. It tracks caller intent separately from whether a lock is held, and it learns about browser releases only through the sentinel's `release` event. Lock: `packages/fundamentals/hooks/src/tests/useWakeLock.test.ts`. A gate validating a hand-maintained list against a directory must check both directions: `scripts/check-native-cosource.ts` fails on a declared file that does not exist and on an existing Kotlin file declared nowhere. SDK-dependent files are declared in `pyreon.native.kotlinSdkOnly`.

---

### Run a peer's serialization; do not re-implement it.

PMTC resolves literal `@pyreon/http` endpoint URLs at compile time with the same primitives the web's `buildUrl` uses: `encodeURIComponent` for path segments and a real `URLSearchParams` for the query (they differ: space → `%20` vs `+`, `'` literal vs `%27`). Use a function replacement for path params, because a string replacement interprets `$&`, `` $` ``, `$'` and `$$`. Assert byte-equality against the real `buildUrl`, not a hand-written table. Endpoint options: `json` lowers to `body` + `content-type`, `headers` lowers, and every other `EndpointArgs` field warns by name (`ENDPOINT_LOWERED_ARGS` classifies against the real type so a new field cannot be dropped silently). Runtime path params use `PyreonURL.encodePathParam`, which mirrors `encodeURIComponent`. Reference: `packages/native/compiler/src/parse.ts` (`encodePathParam`, `buildQueryString`, `ENDPOINT_LOWERED_ARGS`); locks `native/compiler/src/tests/native-http-url-parity.test.ts`, `native-http-endpoint-options.test.ts`.

---

### A lowering that renames a binding must emit an alias under the source name.

`const Todo = defineFeature({ name, schema })` emits `PyreonFeature_Todo` plus an alias `Todo`, like the sibling `PyreonFieldMeta`/`PyreonZodSchema` lowerings (inline schemas have no source name and no alias). Swift and Kotlin share one namespace for types and values, so a same-named user type still collides; the compiler warns by name for that shape. Emit tests must use the binding in a component body and compile the result; string assertions only show the emitter agrees with itself. When a recognizer declines, check what is emitted instead: an indirect `zodSchema(base)`/`arktypeSchema(base)` now warns (`parse.ts:warnUnloweredSchemaAdapter`) rather than emitting `z`/`type` verbatim. Locks: `native/compiler/src/tests/tier2-feature-emit.test.ts` (real swiftc + kotlinc) and `tier2-validation-emit.test.ts`.

---

### A validation stub stricter than the real runtime rejects correct emit.

Stubs must mirror the real surface: a superset masks breakage, a subset manufactures it. The real `PyreonPermissions` init defaults its parameter on both targets (`init(_ granted: Set<String> = [])`, `PyreonPermissions(granted: Set<String> = emptySet())`), and its Kotlin state is Compose `MutableState`. When a stub-gated emit fails, read the real runtime source before changing the emit. A stub added for one branch of an emit does not cover its siblings: `useStorage` lowers scalars to SwiftUI `@AppStorage` and structs to `@PyreonAppStorage`, and both need stubs. Reference: `packages/native/compiler/src/{swift-stubs,kotlin-stubs}.ts`; lock `native/compiler/src/tests/lowered-hooks-typecheck.test.ts`.

---

### A stub must mirror an extension's SCOPE, not just its name.

Compose's `Modifier.weight` is an extension on `ColumnScope` / `RowScope`, and `@LayoutScopeMarker` (a DslMarker) cuts the outer scope off inside a nested Box. The Kotlin stub declared `weight` as a plain `Modifier` member, so a weighted call compiled anywhere: a Box grandchild or a component root passed the gate and would fail `gradle assembleDebug`. The stub now declares the scopes, the marker, and `BoxScope`. When a layout decision depends on the parent (`<WebView grow>`, `<Spacer>`), the emitter must know the parent at compile time, and the stub must reject the wrong parent. Lock: `native/compiler/src/tests/webview-grow.test.ts` (the stub rejects a mis-scoped weight).

---

### A SwiftUI representable is greedy, so an "ideal" size is not a default.

`.frame(idealHeight: 150)` only applies when the parent proposes no size; a VStack always proposes one, so the same `<WebView>` filled the screen on iOS and was 150dp on Android. Give the unsized default an exact frame and make filling explicit (`grow`). An outer `.frame(maxHeight: .infinity)` cannot enlarge a fixed inner frame, so sizing passes INTO the runtime view as an argument.

---

### A native WebView bridge is for the page the app loaded, not for every frame or origin.

WKWebView script-message handlers and Android `addJavascriptInterface` objects are visible in EVERY frame of whatever document is loaded, and a navigation delegate that does not exist lets the main frame wander to any origin, which then receives `data` pushes and can drive `onMessage`. The web host reaches only same-origin / `srcdoc` frames, so native must match: pin the origin the host's own load commits to (after its redirects), keep the main frame on it (user-tapped link off it → system browser, anything else cancelled), deliver messages only from the main frame of that origin (iOS: `WKScriptMessage.frameInfo.isMainFrame` + `securityOrigin`; Android without androidx.webkit: a per-view token closed over by a main-frame-only shim, plus the main frame's URL origin re-read on the main thread), and push data / relay only while the main frame shows it. Asset `src` must not escape the asset dir (`..`, scheme, backslash), and Android file access is explicitly off. The decisions are pure functions so they run without a device: `PyreonWebView.swift` (`pyreonWebViewNavigationDecision`, `pyreonWebViewMayDeliver`, `pyreonWebViewAssetName`) / `PyreonWebChromePolicy.kt`, locked by `primitives/native/tests/PyreonWebViewTests.swift` and `PyreonWebChromePolicyTest.kt`. Two holes only a device showed: Android never calls `shouldOverrideUrlLoading` for a POST, so the navigation decision must ALSO run on every http(s) main-frame request in `shouldInterceptRequest` (an off-origin one gets an empty 204, which leaves the page in place); and an asset name is checked as a string but loaded as a URL, whose parser deletes tab/CR/LF and trims trailing controls and spaces (`.\t./x` → `../x`), so names containing those characters are refused. The wiring is locked on devices by `examples/native-tasks/android/app/src/androidTest/kotlin/com/pyreon/PyreonWebViewOriginScopeTest.kt` and `examples/native-tasks/ios/UITests/PyreonWebViewScopeUITests.swift` (two loopback origins from `examples/native-tasks/scripts/webview-scope-pages.ts`).

---

### An app type named like a name the Swift runtime spells bare shadows it.

An iOS app compiles every dependency's `native/swift/*.swift` into the app target beside the generated code, and Swift resolves a bare name to the current module's type first. An app model `Task` (native-tasks has one) turned `Task { … }` in `PyreonWebView.swift` into the model's `init(from:)`; `Error`, `Data`, `URL`, `Color`, `State`, `Group`, `Binding`, `Button` and `Identifiable` break other runtime files the same way, and `View` / `Text` / `Date` break the generated file itself. Each package's own Swift gate compiles its files alone and cannot see it. Qualifying one name per runtime file (#4772's `_Concurrency.Task`) does not scale, so the compiler owns it: `SWIFT_RESERVED_NAMES` (`native/compiler/src/swift-reserved-names.ts`) is GENERATED from every shipped runtime Swift file by `scripts/gen-swift-reserved-names.ts` (every capitalised name spelled bare, over-approximated on purpose), and `swift-reserved-rename.ts` renames a user binding on that list to `Name_` in the Swift emit only, before parsing, so every pass and plugin sees one spelling. It renames what a file declares at top level and what it imports from a sibling (`./`, `../`, `@/`, `~/`, `#`) by NAME, so files agree without seeing each other; type-only declarations rename type positions only (`interface Error` leaves `new Error()` global); `Int`/`Double`/`Float`/`Bool`/`String` aliases are exempt; the emit's first line names each rename for hand-written Swift. The rename is injective without seeing other files: a reserved name followed by underscores counts as reserved, so a user's own `Task_` becomes `Task__` and never collides with the renamed `Task`. Import types (`import('./models').Task`) are renamed like imports. **A name the COMPILER synthesizes is the same class** (`interface Video { player: { … } }` lifts `VideoPlayer`, which `PyreonVideoPlayer.swift` calls bare): do not guard synthesis sites one by one; the choke point is the emit's own top-level type declarations (`synthesizedReservedRenames`), which renames each reserved one that is neither the user's nor merged in by a plugin, with the module suffix in a multi-file build. A value counts too: a `private let` in one file and an internal declaration of the same name in another are an `invalid redeclaration`. Kotlin has no such class because the generated code lives in its own package, which no runtime file imports; `pyreon-native build` refuses a `--kotlin-package` that names a runtime package (`RUNTIME_KOTLIN_PACKAGES`). Locks: `native/compiler/src/tests/swift-reserved-names.test.ts` (list freshness, rename shapes, and a real-SDK `swiftc` compile of such an app with every shipped runtime file), `native/cli/src/tests/kotlin-runtime-packages.test.ts`.

---

### A host script that reads a page's `blob:` URL must not use `fetch`.

A `blob:` download in an Android WebView can only be read inside the page, and `fetch(blobUrl)` is a network request to the page's Content-Security-Policy: a common `connect-src 'self'` does not match the `blob:` scheme, so the read fails with "Failed to fetch" (#4945). Keep the Blob instead: wrap `URL.createObjectURL` / `URL.revokeObjectURL` in the injected shim to map each live URL to its Blob (dropped on revoke, the platform's own lifetime, and bounded by count and bytes because a revoke the wrapper never sees would otherwise retain it until navigation) and read it with `Blob.slice` + `FileReader`, which no CSP directive governs; decode a `data:` URL in the host, not with a page `fetch`. Scripts the host evaluates (`evaluateJavascript`) are not subject to `script-src` or Trusted Types, but whatever they do inside the page is subject to the page's other directives. And a download the host allowed that then fails must reach the app through its own callback (`onDownloadError`, with a reason), never only a log, and never `onError`: an app shows a "can't be reached" screen for a load failure, and covering a working page with it is a regression. Lock: `primitives/src/tests/webview-download-shim.browser.test.ts` (real Chromium, `connect-src 'self'`), device test `webHostDownloadReachesOnDownloadAndTheSavePicker` (the hosted page sends the policy).

---

### Every Android WebView must survive its renderer's death.

All WebViews of an app share one renderer process; when it dies (reclaimed, or crashed by a page) each gets `onRenderProcessGone`, and ANY one answering false (the `WebViewClient` default) kills the whole app. So a WebView is built only by `pyreonNewWebView` with a `PyreonWebViewClientBase` (final `onRenderProcessGone` → true), including throwaway ones such as the `window.open` sink (one per host, destroyed with it; post from a main-thread `Handler`: `View.post` on a never-attached view never runs). The handler must remove and destroy the view and never touch it again; the host recomposes a new one (`key(generation)`). Reload with a backoff and cap crashes in a row (`pyreonWebViewRendererGone`), because the shared renderer makes every sibling report a crash; a newer loss must cancel a reload an earlier one scheduled, and a new `html`/`src` starts a fresh count; iOS mirrors it in `webViewWebContentProcessDidTerminate`. Lock: `primitives/src/tests/webview-renderer-gone.test.ts`, `PyreonWebChromePolicyTest.kt`, device `PyreonWebViewRendererGoneTest`.

---

### A WebView callback must be answered exactly once on every path.

An Android `onShowFileChooser` `ValueCallback` that is never answered leaves the page's file input dead until the view is recreated; a dropped WKUIDelegate completion handler raises in WebKit. Answer on success, on denial, on dismissal, when a newer request replaces a pending one, and when the view is released. In Swift 6 the WKUIDelegate methods only match with `@MainActor @Sendable` completion types; a "nearly matches optional requirement" warning means WebKit never calls them. Reference: `primitives/native/kotlin-webview-host/com/pyreon/runtime/PyreonWebChromePolicy.kt` (`PyreonOnceSlot`, `PyreonPermissionQueue`).

---

### A host-injected page API must exist before any page script runs.

A page decides at startup whether it runs in a host, often by checking once (`typeof window.pyreonPostMessage`), so an API defined from a page-lifecycle callback races the page's own scripts: Android's `evaluateJavascript` from `onPageStarted` has no ordering against the new document (#4958, a hand-off that worked on the first load and silently did nothing on later ones), and the web host defined it on the iframe's `load` event, after every page script. Define it at document start on every host: iOS `WKUserScript(.atDocumentStart, forMainFrameOnly: true)`; Android `WebViewCompat.addDocumentStartJavaScript` (androidx.webkit, behind `WebViewFeature.DOCUMENT_START_SCRIPT`) registered BEFORE the load starts, for the load's expected origin; web a `<script>` prepended to `srcdoc` AFTER the page's doctype (a doctype after a script is a parse error and is ignored). Never import a new artifact from an always-compiled native dir: `wire` compiles every `native/kotlin` dir into every app that depends on the package, so `import androidx.webkit.*` in `PyreonWebView.kt` broke every Android app depending on @pyreon/hooks, `<WebView>` or not (the host now lives in the use-gated `primitives/native/kotlin-webview-host`). The calls live in the use-gated `primitives/native/kotlin-webview` (`kotlinOptIn` on `WebView` and the components lowering to it, with the artifact and an R8 keep rule), reached through an interface in the base dir and found by class name (`pyreonWebViewLoadDocumentStart`); without it the host keeps the evaluate path. A use-gated opt-in whose base code can fall back is `degradable: true`: an app module that cannot take its artifact (create-multiplatform 0.54 and earlier do not read `pyreon-native.dependencies`, and run `wire` under `set -e`) gets the dir left out, a warning with the lines and exit 0, never a failed build; a required opt-in (`kotlin-background`) still fails by name. `wire` decides USE from the parsed code (`usedIdentifiers`), not from the word in a comment or string. A document-start script runs in every frame its origin rules match and `file://` has no rule (only `*`), so the script carries its own guard (top frame, expected origin: `pyreonWebViewDocumentStartScript`). Where it cannot run (no artifact, no feature, a web `src` page, a `srcdoc` under a CSP without `'unsafe-inline'`, the first document after a cross-origin redirect) the API must announce itself (`pyreonready`), and the page-side helper must also catch a host from before that event (DOMContentLoaded / load / the next emit). Every message carries the host load's id: one from a replaced load is dropped, and one from the current load posted before `onPageStarted` pinned the origin is held (`pyreonWebViewMessageRoute`). Today only the bridge runs at document start on Android; the download shim is still evaluated from `onPageStarted` / `onPageFinished`, and moves into the same wrapper when #4957 (its `URL.createObjectURL` registry) lands. Locked by `primitives/src/tests/webview-document-start.test.ts` (the raw scripts lifted from `PyreonWebChromePolicy.kt`), `PyreonWebChromePolicyTest.kt`, `PyreonWebViewDocumentStartTest.kt` (the seam compiled and run with no androidx.webkit), `primitives/src/tests/native-opt-in.test.ts`, `native-cli` `cli.test.ts` (an old app module is told the exact Gradle line), `PyreonWebViewTests.bridgeAtDocumentStart` (real WKWebView), `primitives/src/tests/webview.browser.test.tsx` (`DOCUMENT START` / `HYDRATION` / `READY`) and the device test `PyreonWebViewDocumentStartTest`.

---

### Attach an emitted SwiftUI `.task` to a stable-identity view.

SwiftUI ties a `.task` to its host's identity. On a transparent `Group { if isPending { … } else { … } }` (what `<Suspense>`/`<ErrorBoundary>` emit) the modifier lands on the branch, so every loading/error flip cancels and restarts the task and the fetch never settles. `emit-swift.ts:emitSwiftComponent` wraps fetch-bearing component bodies in a `ZStack`. Kotlin's fetch harness is a `LaunchedEffect(Unit)` sibling and needs no wrapper. `swiftc -typecheck` cannot catch this; only a device run can. Locks: `native/compiler/src/tests/fetch-computed-shapes.test.ts` and the `examples/native-tasks/ios` `lifecycle-page` XCUITest (`lc-quote` and `lc-error` both render).

---

### Derive a package's own name and version from its `package.json`.

Hardcoded `registerSingleton('@pyreon/X', '0.24.6', …)` literals go stale on every release, which defeats the duplicate-instance error's version-skew report. Use `import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }` and `registerSingleton(__pkgName, __pkgVersion, import.meta.url)`. The build inlines only those two strings; dev reads the live file.

---

### Guard module-init reads of runtime-injected values.

Cloudflare workerd passes `undefined` for `import.meta.url` and hides `process`; other edge runtimes hide other values. A crash at module evaluation happens before any handler's `try/catch`. `packages/core/reactivity/src/singleton-sentinel.ts:normalizeLocation` returns `'<unknown>'` for a non-string or empty URL. Node always supplies `import.meta.url`, so test with `undefined as unknown as string`. Lock: `reactivity/src/tests/singleton-sentinel.test.ts` ("workerd / undefined import.meta.url").

---

### Never deliver a runtime build artifact only through the filesystem.

Workerd has no filesystem, so `readFileSync` of `template.html` failed and SSR silently shipped the dev entry. The Cloudflare adapter (`packages/zero/zero/src/adapters/cloudflare.ts`) reads the template at build time, inlines it into `globalThis.__PYREON_SSR_TEMPLATE__` in `_worker.js`, then dynamic-imports the handler so the global exists before `createServer → readBuiltTemplate` runs; a static import would hoist above the assignment. `entry-server.ts:readBuiltTemplate` checks the global first and falls back to `readFileSync`. A Node smoke test has a filesystem and cannot catch this. Lock: `zero/src/tests/adapters.test.ts` ("inlines the built SSR template into a global BEFORE dynamic-importing the handler"). **The same break happens on a Node host that BUNDLES the function** (Netlify under `netlify dev` / `node_bundler = "esbuild"`): the bundled module's `import.meta.url` no longer sits beside `template.html`. The Netlify Node function therefore inlines the template in the function module itself, before a dynamic import. Do not put it in a side-effect-only `import "./init.js"`: a bundler drops that import under `sideEffects: false`. Lock: `zero/src/tests/netlify-node-function.test.ts`. **Sibling: with `preferStatic: true`, a published `index.html` that is still the unrendered template shadows SSR for `/`.** Drop it unless `/` was prerendered.

---

### Do not statically value-import a heavy package from a cheap entry point.

`@pyreon/lint`'s LSP module is re-exported from the package index and imported by `cli.ts`, so a top-level `import { analyzeReactivity } from '@pyreon/compiler/analyze'` cold-loaded the whole TypeScript-backed analysis graph for every CLI importer and timed out a CI hook. Keep types as `import type` and lazy-load the value (`packages/tools/lint/src/lsp/index.ts:loadAnalyze`: `_v ??= (await import('@pyreon/compiler/analyze')).analyzeReactivity`). Warm local runs hide this; a CI-only hook timeout on an unrelated `import('../X')` points here. Also verify that a cheap subcommand returns before doing work: `pyreon doctor --help` previously ran the audit. A gate-name substring can appear in both help and an audit report; assert the actual usage header and exercise the built bin.

---

### Never emit a bare `import.meta.hot.accept()` for a module whose exports drive rendered DOM.

A callback-less self-accept re-evaluates the module but leaves the mounted DOM on the old closures and suppresses Vite's full-reload fallback, so the UI stays stale until a manual refresh. The accept callback must re-render with the fresh module Vite passes it, or call `import.meta.hot.invalidate()`. `packages/tools/vite-plugin/src/index.ts:injectHmr` calls `globalThis.__pyreon_hmr_swap__(<id>, freshModule)`, registered by `@pyreon/router`'s `_hmrSwap` and matched to the active lazy route via the `hmrId` that `@pyreon/zero`'s fs-router passes to `lazy()`. Use the namespace Vite passes to the callback; re-running the route's import thunk returns the old module. Lock: `e2e/zero-hmr.spec.ts` (needs a real dev server, browser and file edit).

---

### A catch-all dev middleware must pass through URLs owned by `server.proxy`.

Middlewares added with `server.middlewares.use()` inside `configureServer` run before Vite's internal stack, including the proxy (only the returned-function form runs after). Zero's dev SSR middleware and 404 handler accept any request whose `Accept` includes `text/html` or `*/*` (fetch's default), so they swallowed proxied requests. `packages/zero/zero/src/vite-plugin.ts` captures `Object.keys(resolvedConfig.server?.proxy ?? {})` in `configResolved` and `next()`s matching URLs with `matchesProxyContext`, mirroring Vite's `doesProxyContextMatchUrl` (`^` prefix = RegExp, otherwise prefix match, tested against the full `req.url` including query). It logs `[Pyreon] zero dev: honoring vite server.proxy for: …` once at boot. Dev precedence: fs API routes &gt; `server.proxy` &gt; SSR/404, matching production. Apply the same skip to every catch-all sharing the bug class. `isApiRoute` claims only `.ts`/`.js`, so an `api/*.tsx` page keeps dev SSR. Locks: `zero/src/tests/integration/dev-proxy.test.ts` (real dev server and backend), `proxy-context-match.test.ts`.

---

### Dev diagnostics must own their deferred work and project boundary.

A boot audit and debounced context writer belong to one Vite server: cancel their timers, detach the named watcher listener, and check disposal again after an awaited import. `closeBundle` also runs on dev shutdown. Resolve island audits to the nearest `package.json` (or explicit `packages/` workspace marker), so independent apps do not share a hydration registry audit. Exclude `lib`/`dist`/`build` only at package roots; author `src/lib` and workspace packages named `lib` remain source. Regressions: compiler `island-audit-project-root.test.ts` and Vite `dev-work-lifecycle.test.ts`, including a real middleware server shutdown.

---

### Gate a caching or freezing `transform`-hook precompute on `isBuild`, and announce the dev no-op.

`transform` runs in `serve` and `build`. A precompute that is expensive, caches across the process, or freezes a value derived from HMR-editable source must not run in dev. The rocketstyle-collapse resolver starts a nested Vite SSR server that persists through the dev session and freezes styler classes that ignore theme edits. Vite does call `closeBundle` on dev shutdown; that cleanup does not make a build-only precompute safe during HMR. `@pyreon/vite-plugin` gates it `if (collapseEnabled && isBuild && !isSsr)`, with `isBuild = env.command === 'build'` set in `config()`, and prints one `this.info('[Pyreon] … is build-only …')` per process (`warnedDevCollapse`). Test with a `vi.mock`ed resolver so a missing workspace `lib/` cannot make the gate look irrelevant, and pair a `serve` spec with a `build` spec on the same source. Lock: `vite-plugin/src/tests/rocketstyle-collapse-dev.test.ts`.

---

### A nested build that reconstructs a plugin must carry the user's options across deliberately.

Zero's `ssg`/`ssr`/`isr` modes run a nested Vite build. It cannot reuse the outer `pyreon` instance (a second `configResolved` rewrites captured output paths — see `RE_ADDED_PLUGIN_NAMES`), and a bare `pyreon()` silently drops options such as `ssrTemplate`, which only affects the SSR graph. Either replay the config (`createServer` with no `configFile` override, as the rocketstyle-collapse resolver does) or reconstruct it explicitly. Not every option should be forwarded: `pyreon({ ssr: { entry } })` makes `config()` return `build.rollupOptions.input`, which beats the inline `build({ … })` argument and would hijack the sub-build. `packages/zero/zero/src/inner-pyreon-options.ts` classifies options with a total `Record<keyof Required<PyreonPluginOptions>, 'forward' | 'drop'>`, so a new option fails to compile (TS2741) until classified. Test at the call site: stub vite's `build`, capture the config the real `buildSsrBundle` passes, and read the options off the constructed plugin via its `api` (`PyreonPluginApi`). Lock: `zero/src/tests/ssr-build-forwards-pyreon-options.test.ts`.

---

### An optional native peer must stay external in the nested SSR build.

Zero imports `sharp` only lazily, but Vite externalizes a dependency only when it resolves from the app root. In a workspace (or any layout where the peer resolves only from zero's own `node_modules`) Vite bundled it; rolldown put a shared runtime helper in the sharp chunk, the server entry imported that chunk statically, and the server crashed at startup on the missing native binary. `buildSsrBundle` sets `ssr.external` to `OPTIONAL_NATIVE_PEERS` (every `peerDependenciesMeta[*].optional` entry; a test locks the list against `package.json`). Do not rely on a dynamic `import()` to keep a module out of the startup graph of a bundled output. Lock: `zero/src/tests/ssr-build-optional-peers.test.ts`.

---

### Rebuild `lib/` before debugging an example build's `MISSING_EXPORT`.

`vite.config.ts` imports resolve through the `node` condition (`lib/`), not `bun` (`src/`). Run `bun scripts/bootstrap.ts` (fast when clean). `bun install` runs it automatically, but edits between installs need a manual run.

---

### Always-on instrumentation must defer expensive work to read time.

Dev-mode capture (devtools registry, perf counters, tracing) runs for every event, but most events are never read. At capture, store only the cheapest primitive that allows reconstruction; resolve and memoize it in the read API; drop the primitive after resolving. `.stack` formatting, source-map resolution and `JSON.stringify` are much slower under CI parallel load than locally, so measure worst-case capture cost with a 10k-event micro-benchmark under CI conditions. Provide a `__resetXForTesting()` helper so a registry growing across tests does not cause threshold flakes. Reference: `packages/core/reactivity/src/reactive-devtools.ts` (`_captureCallerLocation` returns a `DeferredLocation { __deferred, err, skipFrames }`; `_resolveLoc(rec)` runs only from `getReactiveGraph`/`getFireSummaries` and memoizes onto `rec.loc`).

---

### Write a generated file only on change by reading first, never `existsSync` then write.

`existsSync` → `readFileSync` → compare → `writeFileSync` trips CodeQL `js/file-system-race` (TOCTOU), and the `existsSync` is redundant. Read inside `try/catch` (treat ENOENT as absent), compare, write. Do not suppress it via `codeql-config.yml` paths-ignore; that is for build-time code-construction false positives. Example: `packages/zero/zero/src/route-types-gen.ts:writeRouteTypes`.

---

### Call the canonical matcher; never add a second one for the simple case.

PMTC's emitted router dispatch compared static routes with `path == "/toolkit"`, which fails for `/toolkit?filter=done` (a `useUrlState` write). Stripping the query still disagrees with `matchPath` on trailing slashes and empty segments. Static branches now call `matchPath` exactly as dynamic ones do (`emit-swift.ts`/`emit-kotlin.ts` route dispatch). When a shape fix and a class fix both exist, bisect three ways (raw `==`, strip-then-compare, `matchPath`), and lock the absence of the second matcher, since both broken forms still call `matchPath` somewhere. Lock: `native/compiler/src/tests/static-route-uses-matcher.test.ts`.

---

### Escape the escape character first.

Escaping `|` in a Markdown table cell without first escaping `\` turns `\|` into `\\|`, which renders as an escaped backslash plus a live pipe (CodeQL `js/incomplete-sanitization`). Always `.replace(/\\/g, '\\\\')` before the delimiter, as `writer.ts:q()` does for string literals. In tests, count delimiters by walking the string and consuming `\X` pairs (a `(?<!\\)` lookbehind has the same bug), and include a fixture with exactly one backslash before the delimiter. Reference: `packages/tools/lathe/src/emit/docs.ts:mdCell`; lock `lathe/src/tests/docs-emit.test.ts` (`mdCells`).

---

### Generated Markdown is read as MDX: untrusted text in it is code, not prose.

`@pyreon/zero-content` compiles `.md` as MDX by default, where `{…}` is a JavaScript expression and `<…>` is JSX; plain Markdown passes raw HTML through. So spec, CMS or user text interpolated into a generated page runs at SSG build time and in the reader's browser unless EVERY interpolation goes through one escaper that is safe for CommonMark, GFM and MDX at once. Rules: (1) prose, headings, link labels and table cells backslash-escape every punctuation character that can open a construct (lathe: `docs.ts:md`, all but `" ' , . ; ?`, plus a leading `1.`); an allowlist of "dangerous" characters is the list someone remembered. (2) Inline code spans take NO backslash escapes (they would render); pick a backtick delimiter longer than any run in the value, pad when it starts or ends with a backtick, and collapse newlines (`docs.ts:code`); fences likewise (`fence`). (3) Never let safety rest on a parse failure: an HTML-comment banner made every page fail MDX compilation, which hid the hole until someone removed the banner. Put markers where every reader accepts them (a YAML comment in the frontmatter). Test through the real consumer and EXECUTE the module (`lathe/src/tests/docs-mdx-safety.test.ts`: zero-content's plugin `transform`, then import and render with a `globalThis` sentinel), bisected against the old escaper with the banner made safe.

---

### An absolute path in a string of generated code ships to browsers

A bundler rewrites import specifiers, never a plain string. `@pyreon/zero`'s route module tagged each lazy route with `hmrId: "<absolute route file>"`, so production client bundles carried the build machine's directory layout and their bytes depended on the checkout path. Emit path metadata only into the graphs that read it: the dev client (HMR) and server graphs (modulepreload lookup) get `hmrId`; a production client build passes `hmrIds: false` (`fs-router.ts`, `vite-plugin.ts`). Test: `loader-route-split.test.ts` builds and scans the client output for the fixture's path.

---

### Every compiled `_setX` helper must restate the `setStaticProp` branches above it.

The compiled template path routes attributes by name straight to `_setAttr`/`_setValue`/`_setStyle`/`_setClass`/`_setHtml` and never calls `setStaticProp`, so any earlier branch must be restated in the helper. Current guarantees:
  - `_setAttr` blocks unsafe URLs (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`) through the shared `guardUrl` in `runtime-dom/src/props.ts`, matching `h()` and SSR.
  - `_setValue` treats `undefined` as empty (`HTMLInputElement.value` maps `null` to `''` but not `undefined`).
  - `_setStyle` clears a string style on a nullish flip, as it does an object style.
  - Lock the paths against each other with a differential test over attribute × payload × &#123;compiled via real `transformJSX` + mount, `h()` mount, `renderToString`&#125;: `runtime-dom/src/tests/setx-superset-differential.test.tsx`. A childless element at module top level stays raw JSX and never reaches `_tpl`, so nest differential fixtures.

---

### Namespace `xlink:href`-style JSX attributes the way the HTML parser does.

`xlink:href` parses as `JSXNamespacedName`; each backend reads names through one qualified-name reader (`jsxAttrName` in `compiler/src/jsx.ts`, `jsx_attr_name` in `native/src/lib.rs`, returning `Cow` because the name must be built) for the bake, the dynamic setter and the prescan. Parsed markup (SSR bytes, the `_tpl` bake via `innerHTML`) gets XLink through the parser's "adjust foreign attributes" step; `setAttribute('xlink:href', …)` creates a null-namespace attribute that `<use>` ignores. `runtime-dom/src/props.ts:foreignAttrNamespace` reproduces the parser for assigned attributes. The table is closed (`xlink:href` namespaces; `xlink:custom` and `xml:base` do not) and applies only in foreign content (`<p xml:lang>` stays null-namespace). happy-dom auto-namespaces by prefix and masks the bug; assert in real Chromium with `getBBox().width`, since an unresolved `<use>` still carries the attribute. `transformJSX` prefers the native binary, so rebuild the `.node` and test each backend. Locks: `compiler/src/tests/native-equivalence.test.ts`, `runtime-dom/src/tests/namespaced-attributes.test.tsx` + `.browser.test.tsx`, `runtime-server/src/tests/namespaced-attributes.test.ts`.

---

### Fold `process.env.NODE_ENV` in Node SSR bundles.

Vite replaces it only in client builds, and `ssr.noExternal` bundles `@pyreon/*` into the server output with the reads intact. Under Node, `process.env` is a native interceptor (a getenv per read; bun's costs ~1ns), and the bare-gate convention puts several reads on hot paths such as signal create/read/write. `@pyreon/vite-plugin` folds the read to a same-length `"production"` literal in `@pyreon/*` package files during production SSR builds (`isPyreonPackageFile`; user code untouched, positions preserved). Open: an unbundled Node consumer importing `lib/` directly still pays the cost. Run micro-benchmarks under Node as well as bun (`scripts/bench/core/reactivity.ts --runtime node`). Lock: `vite-plugin/src/tests/ssr-node-env-fold.test.ts`.

---

### A generator must check what the emitted library validates at construction

`s.discriminatedUnion` registers every member's tag when the module is imported, and `s.enum([...]).min(3)` is a TypeError, so one bad schema kills every export of the generated file. Check the construction precondition in the IR (object members, required fixed-value tag, distinct values) and degrade with a note.
  - Test by IMPORTING the generated module over real specs; a string assertion passes on the throwing emit (`tests/corpus.test.ts`).
  - Put nullability and constraints on the type, not the field, or a component model, array item or parameter silently loses them.
  - Reference: `packages/tools/lathe/src/input/openapi.ts:normalizeUnions`, `src/core/walk.ts` (one exhaustive child walk).

---

### Compiler import detection by raw source regex

Comments and strings look like imports; side-effect, escaped, and comment-separated imports are missed. Use parsed import declarations. PMTC records `CompilerModule.imports`; chart preparation uses that list. Test both false positives and valid import spellings (`compiler-driver-regressions.test.ts`).

---

### Process-global compiler plugin registration

Compilations and projects contaminate each other, and registrations grow with watch invocations. Snapshot versioned registrations per `createCompiler()` instance, isolate custom-pass IR, and reject duplicate targets. Source passes precede runtime preparation; use the same instance for build/check/editor diagnostics (`compiler-plugins.test.ts` in native compiler and CLI).

---

### A JSX-valued attribute the native emitter never READS vanishes silently (the `<Show fallback>` instance, #3788).

The dedicated emitters look attributes up BY NAME (`attrs.find(a => a.name === 'when')`), so an attribute nobody asks for is simply never seen: `<Show when fallback={<Text>…</Text>}>` emitted `if visible { … }` with no `else` and `warnings: []` on both targets, and the screen started EMPTY in exactly the state the fallback covers. `<Suspense>`/`<ErrorBoundary>` had read `fallback` since Gap 3 — `<Show>`, the most common boundary, was the one that did not, and a compiles-and-typechecks gate cannot see an absent branch. **Rule: "the emitter does not read it" must be an OBSERVABLE decision, enforced centrally rather than per tag.** `jsx-slot-attrs.ts` holds the closed set of (builtin tag, JSX-valued attr) pairs consumed (`Show`/`Suspense`/`ErrorBoundary` `fallback`), and both `emit*Jsx` dispatchers warn on any other JSX-valued attribute on a non-user-component tag (user components are exempt: their view-typed props lower as `@ViewBuilder`/`@Composable` slot parameters). `classifyFallback` is the ONE reading of `fallback` for all three boundaries (JSX element, fragment — emitted as its CHILDREN, never one stringified `Group` — or a zero-arg accessor returning one; absent/`null` is no fallback; anything else is a named warning). Reference: `packages/native/compiler/src/{jsx-slot-attrs,emit-swift,emit-kotlin}.ts`; locked by `tests/show-fallback.test.ts`.

---

### A plugin hook documented as "claimed like a hook, alias renamed back" that is not wired into the set the alias pass reads is dead for aliased imports

(the PMTC `functions` seam, Phase 3i). `CompilerPlugin.functions` claims a plain call by name; the parser renames an aliased import (`import { distance as dist }`) back to the claimed name only for names in `nativeLoweredHooks()`, which listed services, `calls` and the static hooks but NOT the plugin's `functions`. Every golden entry passed because no fixture aliased a function, so the gap was invisible until a toy-plugin spec (not flow) did. **Rule: a new registry that feeds a name-keyed pass must be added to every set that pass reads, and its spec must exercise the aliased and the shadowed form, not just the plain one.** Two sibling traps from the same move: the IR callee spelling (`FunctionLowering.irName`) is hashed into synthesised struct names, so a library that shipped before the seam existed must keep its spelling or every emitted name changes; and a declaration payload that embeds an `ExprIR` legitimately carries `undefined` (an untyped lambda's `paramTypes[i]`), so a "must be JSON" check has to refuse functions / `NaN` / class instances / cycles but not `undefined`, which survives `structuredClone`. Reference: `packages/native/compiler/src/parse.ts:nativeLoweredHooks`, `tests/plugin-expression-seams.test.ts` (every seam bisect-verified).

---

### PMTC: a per-file compile that does not know the BUILD it is part of.

PMTC compiles one `.tsx` file at a time, but an app's files compile into ONE Swift module / Kotlin package, so each file must know what its imports point to and what the build actually compiles. Without that, one fact went missing in many places: an imported component's call site dropped its `on*` callbacks (#4969), an exported const was `private` to the file importing it (#4968), an imported store was read through a name that exists nowhere (#4953), a copied cross-file type was declared by every importer (#4949), and `check --typecheck` compiled a module the build never builds (#4944). Three separate per-construct lookups each regressed something that compiled before: every export made module-visible (two files exporting `TITLE` → `invalid redeclaration`), one type owner per imported MODULE (a shared `types.ts` whose types two files import separately → `cannot find type 'Item'`), and a second resolver that read only `export function` (false "the build fails" on `export { f }`, default exports, barrels, aliases). The fix is ONE per-build index (`module-index.ts`) that every cross-file pass consults: import resolution, relative and `tsconfig`/`jsconfig` `paths` + `baseUrl` with `extends` (`module-resolve.ts`, only files under the governing config's directory); the build's real input set (`compiledModules`); and per-DECLARATION ownership: an export is module-visible only when another compiled file imports and USES it, hook-inlined imports included (`importedNames`), a type from a module outside the input set is declared by the first compiled file (case-insensitive POSIX order) whose own compile copies that very type (`inline-hooks.ts` `compiledSet`, record mode run once per file per build), and an imported call is named exactly when no compiled file's parse emits it. A name two compiled files really declare is named by `build` / `check` (`duplicate-bindings.ts`, `duplicate-types.ts`); a namespace import of an app module and an alias that resolves nowhere are named. The index's input set is the APP tree even when `check --source` names one file or a subdirectory (that narrows only reporting; the tree is `--app-source`, else the package's `src/` or the top-level folder holding the file, such as `app/` — never the file's own folder), and the record-mode pass runs in the sibling's own context so answers do not depend on compile order. A module function's name means what LEXICAL SCOPE says where it is written (`scope-resolve.ts`, one resolver for both emitters, keyed by the identifier node): the call stays a call exactly where the innermost binding is that function; a closer signal, computed, const, destructured prop, callback or loop parameter, handler local or `catch` parameter is read instead, and a prop read as `props.fmt` binds nothing. Two flat approximations each broke it: a per-component name set that counted every PROP NAME (`props.fmt + fmt()` became `fmt + fmt` on Kotlin — a wrong value, silently), and the inference TYPE maps used as scope (on Swift a handler's `const stamp = 3` stayed in them for the rest of the component, so `{stamp()}` became `"\(stamp)"`, a function's debug description with only a swiftc warning). Natively a prop IS a bare name, so where a prop and a called module function share one, the function is reached through a file-private alias (`__pyreonFn_fmt`; Swift always, Kotlin when the prop is an applicable function). Never answer "which binding is this" from a type map or a flat set. Do not add a per-construct cross-file lookup; extend the index. Lock: `native-cross-file-compat.test.ts` (what compiled before still compiles; every scope kind with its exact emit), `native-module-function-shadowing.test.ts`, `module-resolve-aliases.test.ts`, `native-cross-file-declarations.test.ts`, `native-cross-file-types.test.ts`, `native-cross-file-hook-closure.test.ts`, cli `cross-file-bindings.test.ts`, `check-app-module.test.ts`.

---

### PMTC: retyping a binding because of its annotation moves the bug to every place it is read.

`const m: Mode = 'off'; show(m)` failed to compile (the binding is a String, `show` takes the `Mode` enum) with no warning (#4972). The first fixes retyped the BINDING as the enum (`let m: Mode = .off`) and then patched each String read of it (`'mode: ' + m`, `send(m)`, `m.toUpperCase()`): every round the review found more positions that compiled on main and no longer did, with zero warnings (`tags.includes(m)` on a `string[]`, `Map<string, …>.get(m)`, `Set<string>.has`, `s === '' ? m : s`, `m || 'none'`, `[m, 'x'].join(',')`, a reassigned `let`, `m === LV`). Per-position read patches do not converge. **Rule: convert at the position whose TYPE requires the other representation, never by retyping the value's binding.** A binding keeps its main type; the enum-typed positions (parameter, prop, struct field, `.set`, signal seed, array element, return, default) go through one funnel per emitter (`emitSwiftAgainst` / `emitKotlinAgainst`): a case literal is the case, any other String a raw-value lookup with a defined result for a non-member (the union's first member). Measure it with a matrix, holders × uses × unions, executed against the web (`native-enum-holder-matrix.test.ts`), and compare its failing cells with main's compiler: zero cells may fail here that pass there. Two sibling traps from the same PR: **a Kotlin entry's `.name` is not its raw value** (`text/plain` was the entry `text_plain`; declare `rawValue` and `@SerialName`), and **renaming a serialized identifier changes stored data** — kotlinx wrote the old entry name into `useStorage`, whose decode resets an undecodable value to its default, so a renamed entry keeps reading the old name (`@JsonNames`).

---

### PMTC: a runtime-crash check that walks one syntactic position.

The Android "LazyColumn inside `verticalScroll`" crash was detected by walking a `<Scroll>`'s JSX children through `<Stack>`s and fragments, so the identical emit reached through a render-prop callback, a conditional or a helper component crashed on device with a clean `check` (#4970). A hazard of the EMITTED tree is checked where the emitter writes each element (`withScrollRole` → `nestedScrollHazard`, against a stack of the scroll frames being emitted), not by a parallel walk of the source that must anticipate every position. **The summary a call site reads must carry everything the inline check knows.** The first cut summarised a same-file component as "renders a `<For>` or a `<Scroll>`" and judged its call site as vertical, so a carousel component (`<Scroll axis="horizontal">`) in a list row, a list bounded by `style={{ height }}` inside the component, and an eager list all warned falsely, while the same shapes written inline did not. One classifier (`scrollRole`: scroller of an axis, lazy or eager, a size bound per axis, a component's exposed scrollers per axis) feeds both the emit-time check and the per-component summary (`collectScrollRenderers` simulates the same frames). **A summary must also carry the frames a component puts AROUND its slots.** Content passed as `children`, a view slot or a render prop is emitted at the CALL site (`Clamp(children = { LazyColumn … })`), outside the component's own frames, so `<For>{() => <Clamp><For/></Clamp>}</For>` with `Clamp` capping its children's height warned falsely, and a list passed into a component's own kept `<Scroll>` was silent. `collectSlotScrollFrames` records, per slot, the nearest frame of each axis around every place the slot is rendered (a scroller frame in any branch wins, a frameless branch passes the call site's through, `bounded` only when every branch bounds), following the component's local view functions and slots forwarded into another component; the emit opens those frames around the slot's content (`withSlotScrollFrames`) and the summary walk does the same. What bounds an axis is decided from the emitted modifier, Compose's actual rule (`styleBoundedAxes`: `height` / `maxHeight`, `width` / `maxWidth`). Modifier ORDER matters: a `<Scroll>`'s own size does not bound the `<Scroll>` (its scroll modifier leads the chain and checks the constraints arriving from outside), but it does bound its CONTENT (`Column(Modifier.verticalScroll().height(300.dp))`: the height node inside the scroll node fixes the Column at 300, so a `<For>` among its children is measured finite). **Check every position a view helper's call is EMITTED, in the expression funnel, not in one child dispatcher**: a check in `emitKotlinChild` alone missed a helper in a ternary, a `<For>` row body and a helper passed by reference as a render prop (`viewHelperScrollHazards`, called from `emitKotlinExpr` for every call and from the render-prop reference path). **Unknown is not unbounded**: a component this file cannot see (a package's, or a plugin's) puts frames of its own around the content it is given, so that content sits in `unknown` frames that never warn; treating it as frameless turns a capping wrapper into a false positive. A component a compiled sibling declares is NOT unseen: the per-build module index hands the file its IR (`CrossFileFacts.components`), and the summaries (`collectScrollRenderers`, `collectSlotScrollFrames`) and `scrollRole` treat it exactly like a same-file component (`isAppComponentKotlin`), so an imported `Clamp` is silent and an imported render-prop wrapper around a `<For>` in a kept `<Scroll>` is named. **Narrowing a check must not drop what the old check caught**: `unknown` alone also silenced the lists main named inside a still-unseen component in a kept `<Scroll>`, so that position keeps main's direct walk (`unseenContentScrollHazard`, main's verdict exactly). **A summary walk that follows calls needs a memo, not only a path guard**: a chain of local view functions each rendering the next twice was walked 2^depth times; each (function, entering frames) is walked once per walk, and components are summarised callee first so a caller-first wrapper chain settles in one round instead of N. Lock: `native-scroll-nested-scroller.test.ts` (every layout asserted as warns or silent, with its inline twin; a multi-file project for imported wrappers, bounding and not; `cli/src/tests/check-nested-scroller.test.ts` asserts main's verdict and the current one for each cross-file layout; a doubling-chain timing against a single chain).

---

### PMTC component constructors treated as plain values.

A mutable package class stored as a body-local `value` was recreated on every native render; Swift's value-const substitution created another instance at every handler use, and map-shaped type inference changed class methods into dictionary operations. Package-owned `declConstructs` must claim such constructor sites and return an `ext` declaration with stable storage and member/method typing. `@pyreon/sized-map` uses `@State` / `remember`; its constructor remains an expression outside component setup. Match imported constructors through `ModuleScan.isImportedReference`, not a file-wide set of local spellings: parameters, local declarations, and nested scopes can shadow the import. Locked by `native-sized-map-bindings.test.ts` and `import-reference.test.ts`, plus `native-sized-map-state.test.ts` against the shipped classes and platform stubs, plus real SwiftUI when available.

---

### A module-wide "covered" flag plus a hand-kept deny list is a silent-hole generator — judge an export by what SURVIVED, not by which list names it

(the example-sweep finding, 2026-10). The post-emit "has NO native lowering" check skipped every export of a module that had per-export advice, and `@pyreon/reactivity` declared `unsupported: ['batch','untrack','effectScope']` (a list of what does NOT work, because listing what does would be most of the package). So `isClient`, `getCurrentScope`, `renderEffect`, `createRef<T>()` compiled to `let x = isClient` with NO warning, and every new export joined the hole by default. **Rule: coverage is decided per export, by the import-level warning that would actually fire for THAT name; everything else is judged by the emitted text** (a call, a generic call — the emit drops the `<T>()` and leaves a bare identifier — or a value reference survives undeclared). Three false-positive traps found by running it over the golden corpus: a plugin's lowered output can legitimately contain the same spelling (`model(`, `line(` — exempt `supported` exports), a Kotlin named argument (`AsyncImage(model = …)`) and a Swift label (`name:`) are not references, and a name that appears only inside its own `import` line is not a use. A Pyreon TYPE used as an annotation (`(s: TransitionStage) => …`) survives the same way and gets the same check (`verbatimPyreonTypeWarnings`, explicit `import type` only). Measure it, don't argue it: `bun scripts/native-example-sweep.ts` compiles every manifest `api[].example` on both targets with the real swiftc/kotlinc and buckets each as clean / warned-ok / warned-fail / incomplete (a fragment naming undeclared helpers, not a compiler gap) / **SILENT-FAIL**; silent failures went 134 → 4 across the three fixes. Three of the first run's "silent failures" were the HARNESS (a slash-joined api name rejected, the module path read as an import, an import hoisted only before the first non-import line) — read the failing example before fixing the compiler. Reference: `packages/native/compiler/src/verbatim-call-warning.ts` + `parse.ts:collectAliasImports`; locked by `native-verbatim-pyreon-call.test.ts` (bisect-verified). **The check was scoped to `@pyreon/*` imports, and that left the most ordinary third-party shape silent (2026-10, found by probing validation's "runtime-only" remainder).** A bare `import { z } from 'zod'` + `const User = z.object({…})` outside a Pyreon adapter survives verbatim — `private let User = z.object((name: …))` — and nothing said so, even though PMTC reads zod / valibot / arktype ONLY through `zodSchema(…)` / `valibotSchema(…)` / `arktypeSchema(…)` (or the first-party `s`). The documented examples never hit it (they all wrap the schema), so the 920-example sweep read 0 silent failures while the hole sat one import away. **Rule: a gate keyed on a package-name prefix covers exactly the packages its author was thinking of — enumerate the third-party libraries PMTC knows about and judge them by the same SURVIVAL test.** `THIRD_PARTY_SCHEMA_LIBRARIES` now joins the check, with a message that names the adapter; a namespace import (`import * as v`) is judged through the namespace; a schema an adapter consumed never survives so draws nothing. The first corpus run found a TRUE positive immediately: `validate-58`'s multi-declarator `const a = zodSchema(…), b = zodSchema(…)` is not lowered, so `z` was being emitted silently. Locked by `native-third-party-schema-verbatim.test.ts` (bisect-verified: not extending the survival check fails 4, not collecting the import fails 2).

---

### A per-target emit-context hook that answers "nothing" on ONE target makes the two targets encode the same value differently

(PMTC uploads, 2026-10). `EmitContext.rowFields(type)` resolved a file-scope `interface Meta { … }` on Kotlin (`_kotlinStructDefs`) but on Swift consulted only component-synthesized structs, so it returned `[]` there. The multipart writer asks "is this value a struct?" to decide whether a part is `JSON.stringify(value)`: Android sent `{"tag":"a","n":1}`, iOS sent Swift's `String(describing:)` of the struct, and every per-target emit test passed because each target was internally consistent. Found only by a spec asserting the SAME source on BOTH targets. **Rule: a plugin-facing context hook must resolve the same scopes on every target — and a "not found" answer that degrades silently (`[]`, `undefined`) is the dangerous shape, because a caller cannot tell "has no fields" from "this target could not look". Assert cross-target agreement, not just per-target output.** Sibling found in the same pass: a service method with no declared return type infers `unknown`, so `const uri = await picker.pick(); if (uri === null) return` could not narrow — every later read stayed `String?` and failed swiftc. A method a narrowing depends on must be typed (`ServiceDescriptor.methodReturns`). Bisect-locked in `native/compiler/src/tests/native-upload-requests.test.ts`.

---

### OkHttp's `String.toRequestBody(type)` appends `; charset=utf-8` to a type that has none — the bytes on the wire differ from `fetch`

(PMTC requests, 2026-10). `"{...}".toRequestBody("application/json".toMediaType())` sends `Content-Type: application/json; charset=utf-8`, while the web sends `application/json` for the same `json` call; a server (or a signature over headers) that compares the type exactly sees two different requests from one source file. Found by the Android device test reading the reflected header, not by any unit test (the runtime's executor is OkHttp-dependent, so it is typecheck-only against stubs). **Rule: hand OkHttp BYTES (`toByteArray(UTF_8).toRequestBody(type)`) whenever the Content-Type must be exactly what the caller or the web chose; the String overload is a convenience that edits the header.** Reference: `packages/native/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonHttpOkHttp.kt`.

---

### A native emit that reads a call's arguments INSIDE the scheduled closure (`Task {…}` / `scope.launch {…}`) sends the values of a later moment

(PMTC request lowering, 2026-10). The web evaluates `save.mutate({ json: { name: name() } })`'s arguments when the call RUNS, so `save.mutate(…); name.set('')` sends the name. A Swift `Task { … }` body and a Kotlin `launch { … }` body run AFTER the handler returns — building the request in there reads `name` after it was cleared, and the server gets `""`. Nothing fails: the emit compiles, the request succeeds, the bytes are wrong. **Rule: anything the web evaluates synchronously at a call site must be evaluated synchronously natively — build it as an ARGUMENT (or a `let` before the closure) and hand the finished value to the deferred work.** `useMutation` passes the built `PyreonHttpRequest` into the runtime (`save.mutate(PyreonHttpRequest(…), op)`); a fire-and-forget endpoint call builds it before `launch` (`PyreonHttpRequest(…).let { r -> scope.launch { … } }`). Same rule one level down: Kotlin also flips `begin()` before the launch, because the web goes `pending` before its first await. The device test clears the field in the same handler, so a late read shows up as the wrong reflected body. A second trap from the same arc: **when a web semantic is FIXED, grep the native resolver for the old one** — `@pyreon/http` changed per-call headers from replace to merge, and the native endpoint resolver kept replacing, with a comment still describing the old web behaviour.

---

### A native control whose DEFAULT differs from the web element it stands for — state the web default explicitly in the emit

(the Compose `TextField` instance, 2026-10, #3980). Material's `TextField` defaults to `singleLine = false`, so every `<Field>` — documented and typed as a one-line `<input>` — wrapped long text onto more rows and inserted a newline on Return on Android ONLY; iOS `TextField` and the web `<input>` are single-line. Nothing failed: the emit compiled, the device tests typed short ASCII without a newline, and the divergence was only visible by asking what the control does with input the tests never sent. **Rule: when a primitive lowers to a platform control, list the control's defaults that bear on the web contract (line mode, autocorrect, capitalization, keyboard, scroll) and emit each one the web element implies — an omitted argument is a decision made by the platform's designers, not by us.** Fixed by emitting `singleLine = true` for the single-line shape (`minLines`/`maxLines` for `multiline`); the shape decision is shared by both emitters in `packages/native/compiler/src/field-shape.ts` so the two targets cannot disagree about what a text area drops. Locked by `field-multiline.test.ts`.

---
