---
title: "@pyreon/compiler — API Reference"
description: "JSX reactive transform (Rust native + JS fallback) plus the Reactivity-Lens sidecar, React→Pyreon migration, and project audits"
---

> **Generated** from `compiler`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [compiler](/docs/compiler).

Pyreon's JSX-to-reactive transform. `transformJSX` dispatches to a Rust native binary (napi-rs, 3.7-8.9× faster) and falls back per-call to the pure-JS `transformJSX_JS` when the binary is unavailable (CI, WASM, wrong platform); the two backends are asserted byte-identical by 180+ cross-backend equivalence tests. Emits `_tpl()` (cloneNode templates) + per-text-node `_bind()`, hoists static JSX, inlines `const`-from-`props`, and auto-calls bare signal references in JSX. Also ships the experimental Reactivity-Lens sidecar (`analyzeReactivity` — surfaces the compiler's own per-expression reactive/static decision back to editors), React-pattern detection + one-shot migration, the Pyreon anti-pattern detector behind the MCP `validate` tool, and the syntactic project audits powering `pyreon doctor` (test-environment / islands / SSG).

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

the web JSX compiler + build tooling itself; the native sibling is @pyreon/native-compiler — nothing here ships to an app runtime

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Lean main entry — `@pyreon/compiler` is TypeScript-free (transformJSX, plain pre-pass, defer-inline, fs-route convention, island naming). The `typescript`-backed surface is behind subpaths: `/analyze` (detectors, migrators, Reactivity Lens), `/audits` (pyreon doctor audits + generateContext), `/validate` (@pyreon/validate analyzer/emitter); `/diagnose` + `/plain` + `/fs-route-convention` + `/jsx-auto-imports` (the elements a `.tsx` file uses without an import) are TS-free too
- Dual-backend transformJSX — Rust native (napi-rs) with automatic per-call JS fallback, byte-identical output
- Reactivity-Lens: analyzeReactivity / formatReactivityLens surface the compiler’s per-expression reactive-vs-static verdict (live/static/hoisted), served as editor inlay hints via `@pyreon/lint --lsp`
- Scope-aware signal auto-call: bare &#123;count&#125; → &#123;() =&gt; count()&#125;, shadowing-correct, knownSignals seeds cross-module
- detectReactPatterns + migrateReactCode — "coming from React" diagnostics + one-shot codemod
- detectPyreonPatterns — 16 "using Pyreon wrong" anti-pattern codes (the MCP validate detector); migratePyreonCode auto-fixes the 3 mechanically-safe ones
- Project audits: auditTestEnvironment / auditIslands / auditSsg (power pyreon doctor)
- transformDeferInline — &lt;Defer&gt; namespace-import inlining pass
- generateContext — project scanner producing the AI .pyreon/context.json
- fs-route convention + island naming — zero’s route/island name derivations (filePathToUrlPath / isApiRoute / apiFilePathToPattern / deriveIslandName), single-sourced here for zero + vite-plugin + the project scanner

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`transformJSX`](#transformjsx-function) | function | The production entry point. |
| [`transformPlain`](#transformplain-function) | function | The Plain Mode pre-pass — a source-to-source rewrite that runs automatically inside `transformJSX` BEFORE either… |
| [`migrateToPlain`](#migratetoplain-function) | function | The classic → Plain Mode codemod, and the analysis behind the `pyreon plain` readiness report. |
| [`transformJSX_JS`](#transformjsx_js-function) | function | The pure-JS reactive pass (parses via `oxc-parser`). |
| [`analyzeReactivity`](#analyzereactivity-function-experimental) | function | Reactivity-Lens entry point (experimental). |
| [`formatReactivityLens`](#formatreactivitylens-function-experimental) | function | Renders an `analyzeReactivity` result as an annotated-source CLI / debug view — each spanned expression gets an inline… |
| [`analyzeValidate`](#analyzevalidate-function-experimental) | function | Build-time analogue of @pyreon/validate's runtime JIT: reads `s.*` schema DEFINITIONS from source and parses each into a… |
| [`emitValidator`](#emitvalidator-function-experimental) | function | Emits a monomorphic, fully-inlined validator FUNCTION SOURCE for an emittable `analyzeValidate` IR node — straight-line… |
| [`findSyntaxErrors`](#findsyntaxerrors-function) | function | Every syntax error the TypeScript parser reports for `code`, in source order, as… |
| [`detectReactPatterns`](#detectreactpatterns-function) | function | AST-based detector for "coming from React" mistakes — 19 codes today: React-package imports (`react-import`,… |
| [`migrateReactCode`](#migratereactcode-function) | function | One-shot React→Pyreon codemod whose output updates: `useState`→`signal` with every read rewritten to `x()` and every… |
| [`migratePyreonCode`](#migratepyreoncode-function) | function | Pyreon→correct-Pyreon codemod (the parallel to `migrateReactCode`). |
| [`hasReactPatterns`](#hasreactpatterns-function) | function | Fast regex pre-filter — returns whether `code` is worth a full `detectReactPatterns` AST walk. |
| [`diagnoseError`](#diagnoseerror-function) | function | Maps a raw runtime/build error string to a structured `ErrorDiagnosis` (likely cause + actionable fix) for known Pyreon… |
| [`detectPyreonPatterns`](#detectpyreonpatterns-function) | function | AST-based (TypeScript compiler API) detector for "using Pyreon wrong" mistakes — 25 codes today (`for-missing-by`,… |
| [`hasPyreonPatterns`](#haspyreonpatterns-function) | function | Fast regex pre-filter for `detectPyreonPatterns` — deliberately loose (the AST walker is the precise gate); only has to… |
| [`auditTestEnvironment`](#audittestenvironment-function) | function | Scans every `*.test.ts(x)` under `startDir` for the mock-vnode anti-pattern (constructing `{ type, props, children }`… |
| [`formatTestAudit`](#formattestaudit-function) | function | Human-readable renderer for an `auditTestEnvironment` result; `options.minRisk` filters the floor (`high` \| `medium` \|… |
| [`auditIslands`](#auditislands-function) | function | Project-wide syntactic island audit — five cross-file detectors (`duplicate-name`, `never-with-registry-entry`,… |
| [`formatIslandAudit`](#formatislandaudit-function) | function | Text renderer for an `auditIslands` result — each finding with file path + line/column + an actionable fix suggestion. |
| [`auditSsg`](#auditssg-function) | function | Project-wide syntactic SSG audit — three detectors: `404-outside-layout-dir` (`_404.tsx` not co-located with… |
| [`formatSsgAudit`](#formatssgaudit-function) | function | Text renderer for an `auditSsg` result — file path + line/column + actionable fix per finding. |
| [`transformDeferInline`](#transformdeferinline-function) | function | Standalone pre-pass that inlines `<Defer>` namespace-import boundaries. |
| [`composeMappings`](#composemappings-function) | function | Compose the `mappings` of two single-source V3 maps from positioned-edit transforms: `outer` maps C → B, `inner` maps B… |
| [`generateContext`](#generatecontext-function) | function | Project scanner — walks the source tree and produces a structured `ProjectContext` (routes, islands, components) that… |
| [`filePathToUrlPath`](#filepathtourlpath-function) | function | The `@pyreon/zero` fs-route convention: extension-stripped route file path → URL pattern (`index` collapses, `[id]` →… |
| [`isApiRoute`](#isapiroute-function) | function | True for a zero file-based API route: a `.ts`/`.js` file inside the TOP-LEVEL `api/` directory of the routes dir (path… |
| [`apiFilePathToPattern`](#apifilepathtopattern-function) | function | API route file path → URL pattern, keeping the `api/` prefix (it IS part of the URL): `api/posts.ts` → `/api/posts`,… |
| [`deriveIslandName`](#deriveislandname-function) | function | The island auto-name derivation: `const X = island(…)` (no explicit `name:`) in file F gets the registry name… |

## API

### `transformJSX` `function`

```ts
transformJSX(code: string, filename?: string, options?: TransformOptions): TransformResult
```

The production entry point. Tries the Rust native binary first (3.7-8.9× faster) and falls back per-call to `transformJSX_JS` inside a try/catch so a native panic never crashes the Vite dev server. Output (`{ code, usesTemplates?, warnings, map?, reactivityLens? }`) is byte-identical across both backends, the V3 source `map` included (present whenever the code changed; a Plain Mode pre-pass map is composed underneath, so it always maps to the text you passed). `options.ssr` skips the `_tpl()` template optimization so `@pyreon/runtime-server` can walk the VNode tree; `options.knownSignals` seeds cross-module signal auto-call; `options.reactivityLens` collects the additive `ReactivitySpan[]` sidecar (codegen is byte-identical whether or not it is collected).

**Example**

```tsx
import { transformJSX } from "@pyreon/compiler"

const { code, warnings } = transformJSX(
  "export const App = () => <div>{count()}</div>",
  "App.tsx",
  { knownSignals: ["count"] },
)
```

**Common mistakes**

- Expecting `transformJSX` to throw on a native panic — it never does; it silently falls back to the JS backend (correctness-equivalent, just slower)
- Passing user component source WITHOUT `ssr: true` when feeding the result to `@pyreon/runtime-server` — SSR needs the `h()` VNode tree, not `_tpl()` clone templates
- Assuming bare `{count}` is auto-called for an IMPORTED signal without seeding `knownSignals` — the compiler only tracks `const count = signal(...)` declared in the same file unless told otherwise
- Treating the output as standalone/portable — the emitted code calls internal runtime helpers (`_tpl`/`_setChild` from `@pyreon/runtime-dom`, `_bind` from `@pyreon/reactivity`, `_rp` from `@pyreon/core`, …) that only the Pyreon packages provide. Unlike Babel's JSX→`React.createElement` (where the runtime is just React), transformed code cannot run without the Pyreon runtime.

**See also:** `transformJSX_JS` · `analyzeReactivity`

---

### `transformPlain` `function`

```ts
transformPlain(code: string, filename?: string, options?: PlainOptions): PlainTransformResult | null
```

The Plain Mode pre-pass — a source-to-source rewrite that runs automatically inside `transformJSX` BEFORE either backend, so the rest of the pipeline needs zero plain-mode awareness. A module activates by carrying the `'use plain'` directive or importing from `@pyreon/core/plain`; everything else returns `null` byte-untouched. It rewrites `let x = state(0)` → `const x = signal(0)`, every read of a state/derived binding to a tracked call, every write to `.set(...)` (compound, update, and logical-assign forms included), `derived(expr)` → `computed(() => expr)`, `effect(fn)` with TOTAL tracking (conditionally-read state is subscribed via a hoisted prologue so a branch flip or post-`await` read never loses its subscription), destructured component props to live `props.*` reads (nested patterns read live paths, a top-level rest becomes a descriptor-copying `splitProps`), destructuring assignment onto state (`[a, b] = [b, a]`) into per-target writes with exact JS semantics, `signalOf(x)` to the bare signal and `state.from(sig)` / `derived.from(sig)` to an adopted binding, and a component-body `if (<reactive>) return <jsx>` into a returned accessor. DEEP state: a LITERAL object/array initializer lowers to `signal(createStore(...))` — member reads track per-key, member writes and array mutations (`todos.push`) notify, whole reassignment replaces the store; `state.raw(v)` opts out to a shallow signal, and a non-literal argument is always shallow (the split is static). Deliberately out of scope, each with a loud warning instead of a silent wrong answer: deep mutation of SHALLOW state, a rest inside a nested props pattern or a computed props key, compound-assign on a deep-state binding. `options.knownSignals` marks imported signal bindings so cross-module reads rewrite too; `options.force` (set by `pyreon({ plain: true })`) activates a module with no marker, and a `'use classic'` directive opts it back out.

**Example**

```tsx
import { transformPlain } from "@pyreon/compiler"

const result = transformPlain(
  `'use plain'
import { state } from '@pyreon/core/plain'
let count = state(0)
export const inc = () => { count = count + 1 }`,
  "store.ts",
)
// result.code: const count = signal(0) … count.set(count() + 1)
```

**Common mistakes**

- Calling it directly in a build pipeline — `transformJSX` already runs it (and strips the markers, making a second run a no-op); direct calls are for tests and tooling
- Mutating a property of SHALLOW plain state (`state.raw` / non-literal initializers) and expecting a re-render — shallow state notifies on REPLACEMENT; use a literal initializer for deep state, where `obj.k = v` and `.push` just work
- Expecting a plain `.ts` store module to work without the vite plugin — the markers are compile-time only; unprocessed code throws `[Pyreon] state() … reached the runtime` by design
- Assigning to an IMPORTED plain-state binding — ESM imports are read-only; export a setter function from the owning module (the live-binding law: exports carry the signal)

**See also:** `transformJSX` · `detectPlain` · `migrateToPlain`

---

### `migrateToPlain` `function`

```ts
migrateToPlain(code: string, filename?: string): MigrateToPlainResult
```

The classic → Plain Mode codemod, and the analysis behind the `pyreon plain` readiness report. Per-BINDING convertibility: a `signal`/`computed` binding converts only when EVERY reference has a plain form — `x()` reads drop the call, `x.set(v)` becomes `x = v`, a simple single-param arrow `.update` is param-substituted, `.peek()` becomes `untrack(() => x)`, `effect` calls move to the plain marker import. Any other reference (a signal passed as a VALUE, `.subscribe`/`.direct`, a `.set` whose result is used, a reassigned binding) DECLINES that binding with a named `PlainDeclineCode` and leaves it byte-untouched — the declined histogram is field data for which rewrite to build next. Object/array-literal signals convert to `state.raw(...)`, never bare `state(...)`: classic signals are replace-the-value, and the codemod never changes semantics (deep state is a human opt-in). Files already in the dialect return `alreadyPlain: true` untouched, making `--write` idempotent.

**Example**

```tsx
import { migrateToPlain } from "@pyreon/compiler"

const r = migrateToPlain(
  `import { signal } from '@pyreon/reactivity'
const count = signal(0)
export const inc = () => { count.set(count() + 1) }`,
  "store.ts",
)
// r.code: let count = state(0) … count = count + 1
// r.converted: ['count']; r.declined: []
```

**Common mistakes**

- Expecting object-literal signals to become DEEP state — the codemod emits `state.raw(...)` to preserve classic replace semantics; switching to deep state (proxy mutation) is a deliberate human edit
- Treating a declined binding as a failure — per-binding decline is the safety model; the file still converts its other bindings and the declined ones keep working classic-style in the same module
- Running it on generated or vendored code wholesale — the readiness report (`pyreon plain` without `--write`) exists to review the cost first

**See also:** `transformPlain` · `detectPlain`

---

### `transformJSX_JS` `function`

```ts
transformJSX_JS(code: string, filename?: string, options?: TransformOptions): TransformResult
```

The pure-JS reactive pass (parses via `oxc-parser`). Same signature and byte-identical output to the native path — `transformJSX` calls it as the fallback. Call it directly only when you need backend-deterministic output (the Reactivity-Lens forces this path so the sidecar is always emitted regardless of whether the native binary is installed).

**Example**

```tsx
import { transformJSX_JS } from "@pyreon/compiler"

// Backend-deterministic — never dispatches to the native binary.
const { code } = transformJSX_JS("<div>{name()}</div>", "x.tsx")
```

**Common mistakes**

- Reaching for it in a production build to be "safe" — it is the SLOW fallback (the native binary is 3.7-8.9× faster). Use `transformJSX`; it already falls back to this path per-call inside a try/catch. Call `transformJSX_JS` directly only when you need backend-deterministic output (tests, the Reactivity-Lens sidecar).
- Expecting a simpler/lighter transform than the native path — the output is BYTE-IDENTICAL (locked by the cross-backend equivalence + fuzz tests). It is not a reduced pass, just the same pass in JS.

**See also:** `transformJSX`

---

### `analyzeReactivity` `function` — **experimental**

```ts
analyzeReactivity(code: string, filename?: string, options?: { knownSignals?: string[]; isExcerpt?: boolean }): AnalyzeReactivityResult
```

Reactivity-Lens entry point (experimental). The compiler ALREADY decides per-expression whether code is reactive while emitting codegen; this surfaces that ground truth back to the author instead of discarding it. Returns `{ findings, spans }` — `findings` merges the structural codegen decisions (`reactive` / `reactive-prop` / `reactive-attr` / `static-text` / `hoisted-static`) with the EXISTING `detectPyreonPatterns` footguns (`kind: 'footgun'`, carrying the detector `code` and, when the detector suggests one, its rewrite as `fix`) under one (line, column)-sorted taxonomy. Forces the JS backend so the sidecar is always present. Absence of a span is “not asserted”, never an implicit static claim.

**Example**

```tsx
import { analyzeReactivity, formatReactivityLens } from "@pyreon/compiler/analyze"

const result = analyzeReactivity(
  "const A = (props) => <div>{props.name}</div>",
  "A.tsx",
)
for (const f of result.findings) console.log(f.line, f.kind, f.detail)
console.log(formatReactivityLens(code, result)) // annotated-source debug view
```

**Common mistakes**

- Treating the absence of a span as a static guarantee — the Lens is asymmetric: positive spans are RECORDS of a codegen branch; silence means "not analyzed", not "proven static"
- Expecting it to reflect the native backend — it deliberately forces `transformJSX_JS`; codegen is byte-identical so the analysis is sound, native just does not emit the sidecar at production bundle time (it is an editor-only feature)
- Calling it on a hot build path — it is an authoring-time / LSP tool, not part of the production transform pipeline

**See also:** `formatReactivityLens` · `detectPyreonPatterns` · `transformJSX_JS`

---

### `formatReactivityLens` `function` — **experimental**

```ts
formatReactivityLens(code: string, result: AnalyzeReactivityResult): string
```

Renders an `analyzeReactivity` result as an annotated-source CLI / debug view — each spanned expression gets an inline `live` / `static` / `live·prop` / `hoisted` / footgun tag. The LSP surface in `@pyreon/lint --lsp` consumes the structured `findings` directly (inlay hints + diagnostics); this string renderer is for terminals and bug reports.

**Example**

```tsx
import { analyzeReactivity, formatReactivityLens } from "@pyreon/compiler/analyze"

const r = analyzeReactivity(src, "App.tsx")
process.stdout.write(formatReactivityLens(src, r))
```

**See also:** `analyzeReactivity`

---

### `analyzeValidate` `function` — **experimental**

```ts
analyzeValidate(code: string, filename?: string): ValidateSchemaInfo[]
```

Build-time analogue of @pyreon/validate's runtime JIT: reads `s.*` schema DEFINITIONS from source and parses each into a typed IR (`ValidateSchemaInfo` — primitives `string`/`number`/`boolean`/`literal` with their common checks, plus `object`/`array` composition and `.optional()`). Conservative by construction — any shape it doesn't recognize becomes an `unsupported` node and the schema's `emittable` is false, so a partial understanding never yields a wrong validator. Pure, deterministic, TS-compiler-API based. Pairs with `emitValidator` to produce typia-class specialized validators at build time.

**Example**

```tsx
import { analyzeValidate } from "@pyreon/compiler/validate"

const [info] = analyzeValidate("const L = s.object({ e: s.string().email() })")
info.emittable // true
```

**See also:** `emitValidator` · `isEmittable`

---

### `emitValidator` `function` — **experimental**

```ts
emitValidator(node: ValidateNode): string
```

Emits a monomorphic, fully-inlined validator FUNCTION SOURCE for an emittable `analyzeValidate` IR node — straight-line `typeof` / regex / comparison checks specialized to the exact shape, with NO op-array traversal or per-check closure dispatch (the typia-class approach). Returns an arrow expression `(input) => Issue[]` (zero issues ⟺ valid). Throws on an `unsupported` node — guard with `isEmittable` first. Wiring this into @pyreon/vite-plugin (replacing runtime schema construction at a call site) is a follow-up; this is the pure, independently-testable foundation.

**Example**

```tsx
import { analyzeValidate, emitValidator } from "@pyreon/compiler/validate"

const [info] = analyzeValidate("const S = s.string().email()")
const src = emitValidator(info.node)
const validate = new Function("return " + src)()
validate("a@b.co").length // 0
```

**See also:** `analyzeValidate`

---

### `findSyntaxErrors` `function`

```ts
findSyntaxErrors(code: string, filename?: string): SourceSyntaxError[]
```

Every syntax error the TypeScript parser reports for `code`, in source order, as `{ message, line (1-based), column (0-based) }`; empty means it parsed. The detectors, codemods and Reactivity Lens parse with an error-recovering parser and return nothing for code they cannot read, so call this first and never turn their empty result into a clean verdict for input with syntax errors (the MCP `validate` tool, `pyreon check` and `audit_islands` do). Parse mode follows the filename: `.ts`/`.mts`/`.cts` as TypeScript, `.jsx` as JSX, `.js`/`.mjs`/`.cjs` as JavaScript, anything else as TSX. Syntax only: no type checking. A markdown-fenced block parses (the backticks are template literals), so strip fences before calling it.

**Example**

```tsx
import { findSyntaxErrors } from "@pyreon/compiler/analyze"

findSyntaxErrors("export const C = () => <div>", "C.tsx")[0]
// { message: "JSX element 'div' has no corresponding closing tag.", line: 1, column: 24 }
```

**See also:** `detectPyreonPatterns` · `detectReactPatterns`

---

### `detectReactPatterns` `function`

```ts
detectReactPatterns(code: string, filename?: string): ReactDiagnostic[]
```

AST-based detector for "coming from React" mistakes — 19 codes today: React-package imports (`react-import`, `react-dom-import`, `react-router-import`), hooks (`use-state`, `use-effect-mount` / `use-effect-deps` / `use-effect-no-deps` — `useLayoutEffect` included, `use-memo`, `use-callback`, `use-ref-dom` / `use-ref-box`, `use-reducer`), wrappers (`memo-wrapper`, `forward-ref`), JSX (`class-name-prop`, `html-for-prop`, `on-change-input`, `array-map-jsx`) and `.value` writes on signals (`dot-value-signal`). `dangerouslySetInnerHTML` is a supported Pyreon prop and is not reported. Pairs with `detectPyreonPatterns` inside the MCP `validate` tool; the merged result is sorted by line + column.

**Example**

```tsx
import { detectReactPatterns } from "@pyreon/compiler/analyze"

const diags = detectReactPatterns("const [n,setN] = useState(0)", "x.tsx")
console.log(diags[0]?.code) // "use-state"
```

**See also:** `migrateReactCode` · `detectPyreonPatterns` · `hasReactPatterns`

---

### `migrateReactCode` `function`

```ts
migrateReactCode(code: string, filename?: string): MigrationResult
```

One-shot React→Pyreon codemod whose output updates: `useState`→`signal` with every read rewritten to `x()` and every setter call to `x.set(v)` / `x.update(fn)`, `useReducer`→`signal` + a `dispatch`, `useEffect`→`effect`/`onMount`, `useMemo`→`computed` (reads called), `useCallback`/`memo`/`forwardRef` unwrapped (the ref arrives as `props.ref`), `useRef(null)`→`createRef()`, `useRef(v)`→`{ current: v }`, a body-level `const` derived from state → `computed`, a `return` that reads state outside JSX → an accessor, `className`/`htmlFor`/text-input `onChange`, `createRoot(el).render(app)`→`mount(app, el)`, `Fragment`→`<>`, router `Link`/`Outlet`. References are resolved lexically, so shadowing locals are left alone. Returns `{ code, diagnostics, changes, manual }`: `manual` lists every pattern it left in place (with its React import kept) or converted with a caveat, each with a reason and a suggestion.

**Example**

```tsx
import { migrateReactCode } from "@pyreon/compiler/analyze"

const { code, changes, manual } = migrateReactCode(reactSource, "C.tsx")
// manual: [{ line, column, message, suggested }] — e.g. a state read at setup level
```

**See also:** `detectReactPatterns`

---

### `migratePyreonCode` `function`

```ts
migratePyreonCode(source: string, filename?: string, options?: { isExcerpt?: boolean }): PyreonMigrationResult
```

Pyreon→correct-Pyreon codemod (the parallel to `migrateReactCode`). Auto-fixes ONLY the mechanically-safe `detectPyreonPatterns` footguns — `sig(v)`→`sig.set(v)` (signal-write-as-call), `<For key>`→`<For by>` (for-with-key), and dropping `x as unknown as VNodeChild` (as-unknown-as-vnodechild), tracked by `AUTO_FIXABLE_PYREON_CODES`. A change goes by the import, never by the name alone: `signal`, `For` and `VNodeChild` have to come from a `@pyreon/*` package (another package or the file itself can have a `<For>` of its own). It also has to keep what the rest does, so a call whose result is used, a computed, `sig((n) => n + 1)` and the key of the `<For>` itself in a list stay. The edits do not overlap and a second run changes nothing, so the output is safe to apply verbatim. Returns `{ code, changes, remaining }` where `remaining` is every other finding (props-destructured, on-click-undefined, …) that needs a human. For a part of a file, whose imports can be missing, pass `{ isExcerpt: true }`: a name that the source neither imports nor declares is then taken for Pyreon’s.

**Example**

```tsx
import { migratePyreonCode } from "@pyreon/compiler/analyze"

const { code, changes, remaining } = migratePyreonCode(source, "C.tsx")
// code from a chat, without its imports
migratePyreonCode("<For each={rows} key={(row) => row.id} />", "C.tsx", { isExcerpt: true })
```

**See also:** `detectPyreonPatterns` · `migrateReactCode`

---

### `hasReactPatterns` `function`

```ts
hasReactPatterns(code: string): boolean
```

Fast regex pre-filter — returns whether `code` is worth a full `detectReactPatterns` AST walk. Cheap gate for batch scanners (`pyreon check`, doctor's react-patterns gate); never reports diagnostics itself. Derived from one trigger per detector code (`REACT_PATTERN_TRIGGERS`, typed over the code union), so it can over-match but never skips a file a detector would report on.

**Example**

```tsx
import { hasReactPatterns, detectReactPatterns } from "@pyreon/compiler/analyze"

if (hasReactPatterns(src)) report(detectReactPatterns(src, file))
```

**See also:** `detectReactPatterns`

---

### `diagnoseError` `function`

```ts
diagnoseError(error: string): ErrorDiagnosis | null
```

Maps a raw runtime/build error string to a structured `ErrorDiagnosis` (likely cause + actionable fix) for known Pyreon failure shapes. Returns `null` when the error is unrecognised — callers fall back to the raw message.

**Example**

```tsx
import { diagnoseError } from "@pyreon/compiler/analyze"

const d = diagnoseError("props.when is not a function")
if (d) console.log(d.cause, d.fix)
```

**Common mistakes**

- Importing it from `@pyreon/compiler/analyze` (or the old main barrel, where it no longer lives) for CLIENT-SIDE use — `/analyze` transitively `import ts from "typescript"` (via the AST detectors/migrators), dragging the heavy Node-only TS compiler API into the browser bundle. For browser use (the dev throw-time error printer) import from the browser-safe `@pyreon/compiler/diagnose` subpath — `diagnoseError` + its `ERROR_PATTERNS` are pure regex/strings with ZERO `typescript` dependency.
- Feeding it a structured Error object — it matches the error STRING (`error.message`), not an `Error` instance. Pass `err.message`.
- Treating a `null` return as a failure — `null` just means "no known pattern matched"; callers fall back to showing the raw message. Only a non-null `ErrorDiagnosis` carries a cause/fix.

**See also:** `detectPyreonPatterns`

---

### `detectPyreonPatterns` `function`

```ts
detectPyreonPatterns(code: string, filename?: string, options?: { isExcerpt?: boolean; isCompat?: boolean }): PyreonDiagnostic[]
```

AST-based (TypeScript compiler API) detector for "using Pyreon wrong" mistakes — 25 codes today (`for-missing-by`, `for-with-key`, `props-destructured`, `props-destructured-body`, `process-dev-gate`, `empty-theme`, `raw-add-event-listener`, `raw-remove-event-listener`, `date-math-random-id`, `on-click-undefined`, `signal-write-as-call`, `static-return-null-conditional`, `static-early-return-conditional`, `props-early-return-conditional`, `props-object-copy`, `as-unknown-as-vnodechild`, `island-never-with-registry-entry`, `query-options-as-function`, `accessor-uncalled-in-template`, `accessor-uncalled-in-condition`, `charts-legacy-import`, `plain-mode`, `for-stale-item-field`, `css-prop-on-component`, `register-spread-with-id`). The detector arm behind the MCP `validate` tool and `pyreon doctor` `pyreon-patterns` gate. A diagnostic is `fixable: true` exactly when `migratePyreonCode` changes it, which only findings of 3 codes can be (`signal-write-as-call`, `for-with-key`, `as-unknown-as-vnodechild`, listed in `AUTO_FIXABLE_PYREON_CODES`).

**Example**

```tsx
import { detectPyreonPatterns } from "@pyreon/compiler/analyze"

const diags = detectPyreonPatterns(
  "const A = (props) => { const { x } = props; return <i>{x}</i> }",
  "A.tsx",
)
console.log(diags[0]?.code) // "props-destructured-body"
```

**Common mistakes**

- Going by the CODE to offer a repair — go by `fixable` of the diagnostic: `migratePyreonCode` changes only what the file imports from Pyreon, so of two `signal-write-as-call` findings one can be fixable and the other not
- Expecting it to flag `const { x } = props.nested` or an `onMount`-scoped destructure — `props-destructured-body` is deliberately scoped to the canonical `= props` body-scope shape for zero false positives

**See also:** `hasPyreonPatterns` · `detectReactPatterns` · `analyzeReactivity`

---

### `hasPyreonPatterns` `function`

```ts
hasPyreonPatterns(code: string): boolean
```

Fast regex pre-filter for `detectPyreonPatterns` — deliberately loose (the AST walker is the precise gate); only has to avoid skipping a file that might contain a pattern.

**Example**

```tsx
import { hasPyreonPatterns, detectPyreonPatterns } from "@pyreon/compiler/analyze"

if (hasPyreonPatterns(src)) report(detectPyreonPatterns(src, file))
```

**See also:** `detectPyreonPatterns`

---

### `auditTestEnvironment` `function`

```ts
auditTestEnvironment(startDir: string): TestAuditResult
```

Scans every `*.test.ts(x)` under `startDir` for the mock-vnode anti-pattern (constructing `{ type, props, children }` literals or a `vnode()` helper instead of going through real `h()`), the bug class behind PR #197’s silent metadata drop. Classifies each file HIGH / MEDIUM / LOW. Powers the MCP `audit_test_environment` tool and `pyreon doctor --only audit-tests`.

**Example**

```tsx
import { auditTestEnvironment, formatTestAudit } from "@pyreon/compiler/audits"

const r = auditTestEnvironment(process.cwd())
console.log(formatTestAudit(r, { minRisk: "high" }))
```

**See also:** `formatTestAudit` · `auditIslands` · `auditSsg`

---

### `formatTestAudit` `function`

```ts
formatTestAudit(result: TestAuditResult, options?: AuditFormatOptions): string
```

Human-readable renderer for an `auditTestEnvironment` result; `options.minRisk` filters the floor (`high` | `medium` | `low`). The CLI / MCP surfaces also have a JSON path — this is the text view.

**Example**

```tsx
import { auditTestEnvironment, formatTestAudit } from "@pyreon/compiler/audits"

console.log(formatTestAudit(auditTestEnvironment("."), { minRisk: "medium" }))
```

**See also:** `auditTestEnvironment`

---

### `auditIslands` `function`

```ts
auditIslands(rootDir: string): IslandAuditResult
```

Project-wide syntactic island audit — five cross-file detectors (`duplicate-name`, `never-with-registry-entry`, `registry-mismatch`, `nested-island`, `dead-island`). Uses the nearest package.json or packages/ workspace marker, so a consumer app inside a monorepo stays isolated; an explicit workspace audit retains packages/ + examples/ coverage. Includes author src/lib modules and omits package build output. No type-check pass / module resolution. Powers `pyreon doctor --only islands-audit` + MCP `audit_islands`.

**Example**

```tsx
import { auditIslands, formatIslandAudit } from "@pyreon/compiler/audits"

const r = auditIslands(process.cwd())
for (const f of r.findings) console.log(f.code, f.location.relPath)
```

**See also:** `formatIslandAudit` · `auditTestEnvironment` · `auditSsg`

---

### `formatIslandAudit` `function`

```ts
formatIslandAudit(result: IslandAuditResult, options?: IslandAuditFormatOptions): string
```

Text renderer for an `auditIslands` result — each finding with file path + line/column + an actionable fix suggestion. The `--json` CLI path bypasses this for CI gates.

**Example**

```tsx
import { auditIslands, formatIslandAudit } from "@pyreon/compiler/audits"

console.log(formatIslandAudit(auditIslands(".")))
```

**See also:** `auditIslands`

---

### `auditSsg` `function`

```ts
auditSsg(rootDir: string): SsgAuditResult
```

Project-wide syntactic SSG audit — three detectors: `404-outside-layout-dir` (`_404.tsx` not co-located with `_layout.tsx` → no layout chrome), `dynamic-route-missing-get-static-paths` (`[id].tsx` without `getStaticPaths` → silently skipped by SSG auto-detect), `non-literal-revalidate-export` (`export const revalidate = TTL` → a build error in @pyreon/zero, which reads the value without running the module). API routes (`src/routes/api/` or no `export default`) are skipped. Powers `pyreon doctor --only ssg-audit`.

**Example**

```tsx
import { auditSsg, formatSsgAudit } from "@pyreon/compiler/audits"

const r = auditSsg(process.cwd())
for (const f of r.findings) console.log(f.code, f.location.relPath)
```

**See also:** `formatSsgAudit` · `auditIslands`

---

### `formatSsgAudit` `function`

```ts
formatSsgAudit(result: SsgAuditResult, options?: SsgAuditFormatOptions): string
```

Text renderer for an `auditSsg` result — file path + line/column + actionable fix per finding. CI gates use the JSON path instead.

**Example**

```tsx
import { auditSsg, formatSsgAudit } from "@pyreon/compiler/audits"

console.log(formatSsgAudit(auditSsg(".")))
```

**See also:** `auditSsg`

---

### `transformDeferInline` `function`

```ts
transformDeferInline(code: string, filename?: string): DeferInlineResult
```

Standalone pre-pass that inlines `<Defer>` namespace-import boundaries. Fast-paths out entirely when the source contains no `Defer` mention (no parse). Returns `{ code, changed, warnings, map? }` (`map` when `changed`: the rewrite removes import lines, so a caller that transforms further must compose it); runs before the JSX transform in the Vite plugin chain.

**Example**

```tsx
import { transformDeferInline } from "@pyreon/compiler"

const { code, changed } = transformDeferInline(src, "page.tsx")
```

---

### `composeMappings` `function`

```ts
composeMappings(outer: string, inner: string): string
```

Compose the `mappings` of two single-source V3 maps from positioned-edit transforms: `outer` maps C → B, `inner` maps B → A, the result maps C → A. One binary search per outer segment; an outer segment on text the inner map does not cover is dropped. `transformJSX` uses it for the Plain Mode pre-pass and `@pyreon/vite-plugin` for the passes around the compile.

**Example**

```tsx
import { composeMappings } from "@pyreon/compiler"

const mappings = composeMappings(jsxMap.mappings, prepassMap.mappings)
```

**Common mistakes**

- Passing maps with more than one source, or `names` you need kept: the result has one source (index 0) and no names
- Composing in the wrong order: `outer` is the LATER transform (its generated text is the final output)

---

### `generateContext` `function`

```ts
generateContext(cwd: string): ProjectContext
```

Project scanner — walks the source tree and produces a structured `ProjectContext` (routes, islands, components) that `@pyreon/vite-plugin` regenerates into `.pyreon/context.json` for AI agents. Syntactic only; no type-check / bundle.

**Example**

```tsx
import { generateContext } from "@pyreon/compiler/audits"

const ctx = generateContext(process.cwd())
console.log(ctx.routes.length, ctx.islands.length)
```

---

### `filePathToUrlPath` `function`

```ts
filePathToUrlPath(filePath: string): string
```

The `@pyreon/zero` fs-route convention: extension-stripped route file path → URL pattern (`index` collapses, `[id]` → `:id`, `[...slug]` → `:slug*`, `(group)` segments are URL-invisible, special files `_layout`/`_error`/`_loading`/`_404`/`_not-found` are skipped). SINGLE SOURCE OF TRUTH — zero's fs-router re-exports this exact function and the project scanner (`generateContext`) uses it, so the two can never drift. Importable without the compiler barrel via the pure `@pyreon/compiler/fs-route-convention` subpath (no `typescript` cold-load).

**Example**

```tsx
import { filePathToUrlPath } from "@pyreon/compiler/fs-route-convention"

filePathToUrlPath("blog/[...slug]") // "/blog/:slug*"
filePathToUrlPath("(auth)/login")   // "/login"
```

**See also:** `isApiRoute` · `apiFilePathToPattern` · `generateContext`

---

### `isApiRoute` `function`

```ts
isApiRoute(filePath: string): boolean
```

True for a zero file-based API route: a `.ts`/`.js` file inside the TOP-LEVEL `api/` directory of the routes dir (path is routes-dir-relative). NOT nested `posts/api/x.ts` (a page route), NOT `.tsx`/`.jsx` under `api/` (page routes — they still SSR), NOT method-handler `.ts` files outside `api/` (zero registers those as page routes too). Shared by zero's api-route registration and the project scanner — the scanner's old copy accepted `/api/` at any depth and reported API routes zero never serves.

**Example**

```tsx
import { isApiRoute } from "@pyreon/compiler/fs-route-convention"

isApiRoute("api/posts.ts")    // true
isApiRoute("posts/api/x.ts")  // false — page route
isApiRoute("api/page.tsx")    // false — page route
```

**Common mistakes**

- Assuming a nested `posts/api/x.ts` is an API route — only the TOP-LEVEL `api/` directory registers API routes; nested ones are page routes
- Assuming a method-handler `.ts` file outside `api/` becomes an API route — zero includes it in the PAGE route module (broken at render; move it under `api/`)

**See also:** `apiFilePathToPattern` · `filePathToUrlPath`

---

### `apiFilePathToPattern` `function`

```ts
apiFilePathToPattern(filePath: string): string
```

API route file path → URL pattern, keeping the `api/` prefix (it IS part of the URL): `api/posts.ts` → `/api/posts`, `api/posts/index.ts` → `/api/posts`, `api/posts/[id].ts` → `/api/posts/:id`, `api/[...path].ts` → `/api/:path*`. Only meaningful for paths `isApiRoute` accepts.

**Example**

```tsx
import { apiFilePathToPattern } from "@pyreon/compiler/fs-route-convention"

apiFilePathToPattern("api/posts/[id].ts") // "/api/posts/:id"
```

**See also:** `isApiRoute`

---

### `deriveIslandName` `function`

```ts
deriveIslandName(varName: string, relPath: string): string
```

The island auto-name derivation: `const X = island(…)` (no explicit `name:`) in file F gets the registry name `X$<fnv1a6(relPath(F))>` — deterministic and collision-free by construction. SINGLE SOURCE OF TRUTH shared by `@pyreon/vite-plugin`'s transform-time name injection + auto-registry prescan AND the project scanner (`generateContext`), so marker, registry, and reported context names can never disagree. `relPath` is the Vite-root-relative forward-slash path (`islandRelPath(root, absPath)`).

**Example**

```tsx
import { deriveIslandName, islandRelPath } from "@pyreon/compiler"

deriveIslandName("Counter", islandRelPath(root, "/app/src/islands.ts"))
// "Counter$<6-char-hash>"
```

**Common mistakes**

- Passing a `relPath` that is NOT the `islandRelPath(root, absPath)` output (an absolute path, a differently-rooted path, or a Windows backslash path) — the `fnv1a6` hash then differs from the one the transform + prescan + project scanner compute, so the injected marker name and the registry name DIVERGE and the island silently fails to hydrate. Always normalize via `islandRelPath` (root-relative, forward-slash).
- Deriving for a bindingless `island(…)` call (no `const X = …`) — there is no `varName` to build from; give the island an explicit `name:` instead (the runtime throws with guidance when no name reaches it).
- Expecting the derived name to override an explicit `name:` — an explicit `name:` on the island options WINS; derivation only supplies the auto-name when none is given.

**See also:** `generateContext`

---

## Package-level notes

> **Dual backend:** Reverting `src/jsx.ts` (the JS path) is INVISIBLE to anything that goes through the native binary — the Rust path in `native/src/lib.rs` is a parallel implementation, kept byte-identical by the cross-backend equivalence tests. Edits to transform behavior must land in BOTH; the equivalence suite is the gate.

> **Reactivity-Lens is editor-only:** `analyzeReactivity` / `formatReactivityLens` are authoring-time tools (LSP inlay hints via `@pyreon/lint --lsp`, CLI debug). They are NOT consumed at production bundle time and force the JS backend — they never affect emitted code (`reactivityLens` is an additive, byte-neutral sidecar).

> **Detectors are not codemods:** `detectPyreonPatterns` reports `fixable: true` exactly for what `migratePyreonCode` changes: findings of 3 codes (`signal-write-as-call`, `for-with-key`, `as-unknown-as-vnodechild`), where the name comes from Pyreon by its import; every other code — including judgement-requiring reactivity fixes like `props-destructured` and `static-early-return-conditional` — stays `fixable: false`. Do not wire auto-fix UX off the flag for anything outside `AUTO_FIXABLE_PYREON_CODES`.
