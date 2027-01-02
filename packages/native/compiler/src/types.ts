// Internal IR (intermediate representation) for Pyreon → native emit.
//
// The compiler parses a Pyreon JSX source to oxc AST, walks the AST to
// build this IR, then each target emitter (Swift / Kotlin) consumes the
// IR. Decoupling via IR means new targets just add a new emitter; the
// parser-side never changes.
//
// IR shape is intentionally minimal for Phase 0 — only what the seven
// starter fixtures need. Grows as more constructs land.

import type { Binding, BOUND } from './binding'
import type { EffectFile } from './effect-names'
import type { GuardReads } from './guard-reach'
import type { ModuleIndex } from './module-index'

export type TargetLanguage = 'swift' | 'kotlin'

export interface EmitOptions {
  target: TargetLanguage
  /**
   * Every source file this build compiles (absolute paths; `--source` minus web-only entries), used when no
   * `moduleIndex` is passed (an index carries its own). It decides who declares what: a type one file imports from
   * another is declared by its home file when that is in the set, else by the first compiled file (case-insensitive
   * path order) that copies that very type in (`inline-hooks.ts` `compiledSet`); an export is module-visible only when
   * another file of the set imports it. Omitted (one file compiled alone), every importer declares its own copy and
   * every export stays file-private, as before.
   */
  compiledModules?: readonly string[] | undefined
  /**
   * Canonical font name → iOS PostScript name, from the shared
   * `fonts/` dir (read by the CLI's `build` step via `scanFontDir`).
   * `<Text font="Brand">` emits `.font(.custom("<postscript>", …))` on
   * iOS — the PostScript name is the only thing `Font.custom` accepts.
   * Android uses a runtime `res/font` lookup, so it doesn't need this.
   */
  fonts?: Record<string, string>
  /**
   * The file this source came from, used only in diagnostics.
   *
   * A parse error is reported as `file:line:col: message`, and without this
   * every such message names the default `input.tsx` — a path that does not
   * exist, so the position is not just unhelpful but actively misleading.
   * Callers that have a real path should pass it; the default stays for
   * in-memory callers that genuinely have none.
   *
   * It is ALSO what marks the emit as one module of a multi-file build: when
   * set, the file-scope structs PMTC synthesizes for anonymous object literals
   * get a per-module suffix (`__Obj0_k3x9a`), so two generated files in one
   * Xcode target / Gradle source set cannot both declare `__Obj0`. Without it
   * the bare `__ObjN` names are kept, which is correct for a single file.
   */
  filename?: string
  /**
   * The source is Pyreon's OWN runtime code (the chart engine that
   * `gen-native-engine.ts` compiles into `PyreonChartEngine.swift`), not an
   * app's. Its declarations are the very names the Swift runtime reserves, so
   * the reserved-name rename (`swift-reserved-rename.ts`) is skipped. Apps
   * never set it.
   */
  runtimeSource?: boolean | undefined
  /**
   * The build's module index (`module-index.ts`, `createModuleIndex({ compiledModules })`): what this file's imports
   * bind (relative or through `tsconfig` path aliases), what the build compiles, and who declares each declaration. A
   * build passes ONE index to every file, so each sibling is read and parsed once; without one, the transform makes its
   * own for the call from `compiledModules`. Only a file compiled from a real `filename` consults it.
   */
  moduleIndex?: ModuleIndex | undefined
}

export interface ComponentIR {
  /** Component name from `export function NAME(...)`. */
  name: string
  /**
   * Component props parsed from the function's first parameter when it
   * carries an object type annotation. The parameter binding name (`props`,
   * `p`, etc.) is captured separately so the emitter can rewrite member
   * accesses like `props.title` → `title` on the target. Empty when the
   * component takes no params or the param is untyped.
   */
  props: PropIR[]
  /**
   * The first-parameter binding name (`props`, `p`, etc.) used to recognise
   * `<paramName>.field` member accesses inside the body and rewrite them to
   * bare field references on the target. Undefined for prop-less components.
   */
  propsParamName: string | undefined
  /** The author took the props apart in the parameter, and `props-destructure.ts` made each a read: it is the value from the start. */
  propsTakenApart?: true
  /** Top-level declarations inside the component body. */
  decls: DeclIR[]
  /** The expression the component returns. */
  returnExpr: ExprIR
}

export interface PropIR {
  /** Prop name (the field key in the JSX `<Comp x={...}>` site). */
  name: string
  /** Declared type from the TS annotation. */
  type: TypeIR
}

/** A JSON value — what an {@link ExtPayload} may hold (it must survive `structuredClone` and a JSON round trip). */
export type ExtValue =
  | string
  | number
  | boolean
  | null
  | readonly ExtValue[]
  | { readonly [key: string]: ExtValue }

/** A plugin declaration's data: a JSON-serializable record. */
export type ExtPayload = { readonly [key: string]: ExtValue }

/**
 * The open declaration kind. A plugin's `CallRecognizer` produces one (the
 * compiler stamps `plugin` and `name`), and the same plugin's `DeclEmitter`
 * for `type` renders it on each target. `payload` is the plugin's own data and
 * must be JSON — the pass pipeline clones the IR with `structuredClone`.
 */
export interface ExtDecl {
  readonly kind: 'ext'
  /** The owning plugin's `name`. */
  readonly plugin: string
  /** The plugin-local declaration type (a key of that plugin's `decls`). */
  readonly type: string
  /** The binding the author wrote (`const <name> = …`). */
  readonly name: string
  readonly payload: ExtPayload
}

/**
 * The open FILE-SCOPE declaration: a plugin's own top-level item (a schema, a metadata record), emitted
 * beside the file's structs and enums and read by name from elsewhere in the file. A plugin's `topLevel`
 * recognizer produces one (the compiler stamps `plugin`), and the same plugin's `items[type]` emitter renders
 * it. `payload` must be JSON — the pass pipeline clones the IR with `structuredClone`; unlike an
 * {@link ExtDecl}'s it is mutable, because a plugin's own refinement passes edit it in place.
 */
export interface ExtModuleItem {
  /** The owning plugin's `name`. */
  plugin: string
  /** The plugin-local item type (a key of that plugin's `items`). */
  type: string
  /** The binding the item declares. */
  name: string
  payload: { [key: string]: ExtValue }
  /**
   * Declared by ANOTHER file of the app (a store imported from a sibling, `module-index.ts`): the item types and
   * lowers this file's reads exactly as a same-file one, and is not declared again here — the sibling's output
   * declares it, in the same Swift module / Kotlin package.
   */
  external?: true | undefined
}

export type DeclIR =
  /**
   * Reactive signal declaration. The classic shape is `signal<T>(initial)`
   * — emits as `@State` on Swift / `mutableStateOf` on Kotlin.
   *
   * G5 (TodoMVC walkthrough) adds `storageKey` for persistent signals
   * declared via `useStorage<T>('key', default)`. When set, the Swift
   * emit shifts to `@AppStorage("key")` (SwiftUI's persistent property
   * wrapper) and the Kotlin emit shifts to `rememberSaveable` (Compose's
   * state-preservation primitive). `storageKey` is `undefined` for
   * regular signals — emit paths default to the non-storage shape.
   */
  | { kind: 'signal'; name: string; type: TypeIR; initial: ExprIR; storageKey?: string }
  /**
   * Computed value via `computed(() => expr)` or `computed(() => { ... })`.
   * The legacy single-expression form populates `expr`. Multi-statement
   * BlockStatement bodies populate `body` with the full statement
   * sequence — emit produces a multi-statement getter
   * (`private var X: T { let x = ...; if cond { return X } ; return Y }`).
   *
   * Exactly one of `expr` / `body` is populated. Phase 2 follow-up
   * closing the TodoMVC `visible: Any { xs }` typecheck blocker.
   */
  | {
      kind: 'computed'
      name: string
      expr?: ExprIR
      body?: StatementIR[]
      /** The declared type (`computed<T>(…)` or `computed((): T => …)`); fills only what inference leaves unknown, where the value takes its type from context (`computed-type.ts`). */
      type?: TypeIR | undefined
    }
  /**
   * Local function declaration via `const fn = () => { ... }`
   * (Parser-A from `native-platforms-todomvc-walkthrough.md`). Emits
   * as a `private func` on Swift / a private fn on Kotlin.
   *
   * Multi-statement BlockStatement bodies are supported via `body`
   * carrying StatementIR[]; a single-expression arrow body lands as
   * `body: [{ kind: 'return', expr }]` for uniformity.
   */
  | {
      kind: 'function'
      name: string
      params: { name: string; type: TypeIR; defaultValue?: ExprIR | undefined }[]
      returnType: TypeIR
      body: StatementIR[]
      /**
       * `async () => { await … }` / `async function f()`. The body's `await` is only legal inside an async scope, so the
       * emitters wrap the body in `Task { … }` (Swift) / `pyreonAsyncScope.launch { … }` (Kotlin) — fire-and-forget, the
       * same lowering an inline `async` handler gets. A function that RETURNS a value (a Promise a caller may await) has
       * no such lowering and warns instead.
       */
      async?: boolean | undefined
    }
  /**
   * Router instance declaration via `createRouter({ routes: [...] })`
   * from `@pyreon/router`. Phase C4 shipped the SCAFFOLD (bare instance
   * emit); Phase C5 ADDS optional `routes: RouteIR[]` so the emitter
   * can produce per-target route definitions:
   *   Swift   →  @State private var router = PyreonRouter()
   *              + `.navigationDestination(for: String.self)` block
   *                inside the `<RouterProvider>` content closure
   *   Kotlin  →  val router = remember { PyreonRouter() }
   *              + `NavHost { composable("/path") { Component() } }`
   *                block replacing the bare RouterProvider content
   *
   * `routes` is undefined when the parser couldn't extract a literal
   * routes array (e.g. `createRouter()`, `createRouter(opts)` with a
   * non-literal config, or an object literal that doesn't match the
   * expected `{ routes: [{ path, component }, ...] }` shape). In that
   * case the emit falls back to the C4 bare-instance shape — back-compat.
   */
  | {
      kind: 'router'
      name: string
      routes?: RouteIR[]
      /**
       * Global router-level guards: `beforeEach: [fn]` / `afterEach: [fn]`
       * on the createRouter config. Each entry is an IDENTIFIER REF
       * (function name captured at parse time, like `authGuard`). The
       * runtime PyreonRouter's `push`/`replace` chains beforeEach (any
       * returning false blocks the navigation), then runs afterEach
       * fan-out after the path commits.
       *
       * An inline guard is lifted to a file-level helper and named here too.
       * A `beforeEach` entry that cannot be lowered stops the compile, and so
       * does a named `afterEach` function that cannot be. An inline `afterEach`
       * hook that cannot be is warned about and left out: it decides nothing.
       *
       * Undefined when the config declares none.
       */
      beforeEach?: string[]
      afterEach?: string[]
      /**
       * The guards above that take NO parameter (`afterEach: [countVisit]` with `function countVisit()`). The native
       * routers call every guard with the target path, so the emit adapts these with a closure that drops it — a bare
       * reference has the wrong function type on both targets.
       */
      zeroArgGuards?: string[]
      /**
       * `createRouter({ tabs: routerTabs([{ name, root }]) })` — per-tab back stacks
       * (#4060). Literal names and roots only; the router runtime is
       * constructed with them (`PyreonRouter(tabs:)`), and a
       * `<Tabs router={…}>` bound to this router lowers to one native stack
       * per tab. Undefined for a single-stack router.
       */
      tabs?: { name: string; root: string }[]
    }
  /**
   * A component-body `onMount(() => { … })` call — the documented lifecycle
   * escape hatch ("call .start()/.connect() from an onMount"). Lowers to a
   * mount-time harness: SwiftUI `.onAppear { … }` on the stable-identity
   * host (the fetch-arc ZStack — a transparent Group redistributes the
   * modifier onto conditional branches and re-fires it per flip); Compose
   * `LaunchedEffect(Unit) { … }`. A returned cleanup fn is NOT emitted in
   * v1 (named warning). Pre-fix the whole call was a SILENT drop — the
   * component-body walker only handled declarations + return.
   */
  /** `onMount(fn)`. `cleanup` is the body of a returned teardown function, run when the view goes away. */
  | { kind: 'on-mount'; body: StatementIR[]; cleanup?: StatementIR[] | undefined }
  /**
   * `effect(fn)` in a component body. `fn` is the component-scope function the parser lifted the body into
   * (`__pyEffectN`, a sibling `function` decl); `cleanup` says it returns the web effect's cleanup closure (or
   * `undefined`). The emitters run it on appear and again whenever one of the body's reactive reads changes.
   * `tracked: false` is an `onMount` whose cleanup closes over the mount body's locals: run once, never re-run.
   */
  | { kind: 'effect'; fn: string; cleanup: boolean; tracked: boolean }
  /**
   * A PLAIN service container (`useShare`, `useLinking`, `useHaptics`,
   * `useNotifications`, `useBiometrics`, `useImagePicker`, `useFilePicker`,
   * `useCamera`) — see `services.ts`. `hook` names the entry in `SERVICES`
   * that supplies the Swift initialiser and the Kotlin declaration lines, so
   * adding another plain container is one descriptor and no new variant.
   * The hook takes no arguments and has NO reactive state; every call is a
   * member method that flows through unchanged (no `.value` rewrite, no
   * argument transformation).
   */
  | { kind: 'service'; name: string; hook: string }
  /**
   * A declaration a PLUGIN recognized and emits (`CompilerPlugin.calls` /
   * `.decls`). The core never switches on `type`: it dispatches by
   * `(plugin, type)` to the owner's `DeclEmitter`. See {@link ExtDecl}.
   */
  | ExtDecl
  /**
   * Phase 5 (native data/services hook emit). Reactive-container hooks that
   * instantiate the @pyreon/native-runtime-{swift,kotlin} service containers
   * shipped this arc. Each mirrors the `network-status` / `permissions`
   * emit shape (Swift `@State` / Kotlin `remember`); reactive FIELD reads on
   * the binding append `.value` on Kotlin (Compose `MutableState`) and read
   * bare on Swift (`@Observable`), while method calls + plain-Bool getters
   * read bare on both. Per-hook field/method maps live in emit-{swift,kotlin}.
   *
   *   useGeolocation()  → PyreonGeolocation   (lat/lon/accuracy/isAuthorized/error
   *                        + start/stop; maps + uber archetypes)
   *   useWebSocket(url)  → PyreonWebSocket     (lastMessage/messages/isConnected/error
   *                        + send/close; realtime archetype)
   *   useSecureStorage() → PyreonSecureStorage (write/read/remove/contains; finance/auth)
   *   useDatabase()      → PyreonDatabase      (insert/get/all/find/delete/count; offline-first)
   *   usePush()          → PyreonPushNotifications (token/lastNotification/isAuthorized/error)
   *   usePayments()      → PyreonPayments      (products/ownedProductIds/purchasing/error
   *                        + purchase/restore; IAP)
   *   useMap()           → PyreonMapState      (camera/markers/selectedMarker
   *                        + moveTo/addMarker/selectMarker; maps view-state)
   *
   * `useAuth<User>()` is generic (carries `userType`); the rest are non-generic.
   * `useWebSocket(url)` captures the string URL literal arg.
   */
  /**
   * Phase 5b — a plain VALUE const in a component body: `const a = 5 + 3`,
   * `const label = 'Total: '`, `const doubled = base * 2`. Previously dropped
   * (only call-expression decls — signal/computed/hook/fn — were captured),
   * which silently vanished any local const → undefined references on native.
   * Emitted as a body-local `let` (Swift, inside the `body` ViewBuilder where
   * Swift infers the type + it may reference `@State`) / `val` (Kotlin
   * composable body). Captures-once like JS `const` — a `const x = sig()`
   * snapshots the signal (non-reactive), matching web semantics. Non-call,
   * non-arrow inits only (arrows → `function`, calls → signal/computed/hook).
   */
  | {
      kind: 'value'
      name: string
      expr: ExprIR
      /** The declaration's annotation, when written — it steers an object/array literal to its named struct. */ type?: TypeIR
    }

/**
 * Phase C5 — one route entry parsed from `createRouter({ routes: [...] })`.
 * Mirrors the web-side `RouteRecord<TPath>` shape from `@pyreon/router`,
 * intentionally narrowed to PATH + COMPONENT for v1.
 *
 * `path` is captured as the string-literal pattern (`/`, `/users/:id`).
 * The native emit walks it character-by-character — literal segments
 * become exact `==` comparisons (Swift) / fixed strings (Compose); `:name`
 * segments become param-capture slots.
 *
 * `component` is an `ExprIR` so it can carry any reachable component
 * expression — bare identifier (`HomePage`), property access
 * (`pages.Home`), or even a call. Phase 0 supports identifier and
 * member shapes; other shapes fall back to literal emit (the verbatim
 * source string). It is OPTIONAL because a redirect-only route
 * (`{ path: '/', redirect: '/home' }`) carries no component of its own.
 *
 * `redirect` (Phase 3) is a static per-route redirect target — a literal
 * path string. The native emit treats it as a COMPILE-TIME ALIAS: the
 * dispatch branch for `path` renders the redirect target's component
 * directly (no router-runtime push, fully verifiable via swiftc/kotlinc).
 * Only literal `redirect: '<path>'` is captured here; function redirects
 * and runtime `throw redirect()` are a later arc. Chains
 * (`/a → /b → /c`) resolve transitively with a cycle guard; redirect
 * source AND target must both be literal (non-`:param`) paths in v1.
 *
 * Deferred to future arcs: loader, guards, meta, middleware, children
 * (nested layouts), name. The rest extends when a real app needs it.
 */
export interface RouteIR {
  /** Literal path pattern, e.g. `/` or `/users/:id`. */
  path: string
  /**
   * Component to render for this route. Optional — a redirect-only route
   * has no component (its `redirect` target supplies one).
   */
  component?: ExprIR
  /**
   * Phase 3 — static per-route redirect target (a literal path string,
   * e.g. `{ path: '/', redirect: '/home' }`). Compile-time alias to the
   * target route's component; see the interface doc for resolution rules.
   */
  redirect?: string
  /**
   * The route's `beforeEnter` guards, in order. The native emit wraps the matched component in an inline conditional:
   * `if (<guards>) { Component() } else { <fallback> }` — the dispatch runs at navigation time, so the guards are
   * checked before the route renders. A child route renders behind its ancestors' guards too, outermost first
   * (`flattenRouteTree`). On failure the branch renders the router's catch-all, or an "access denied" text.
   *
   * A guard the parser cannot lower is not left out of this list: it stops the compile.
   */
  guards?: RouteGuardIR[]
  /**
   * Phase 3 (nested routes) — child routes of a layout route. When present,
   * this route is a LAYOUT: its `component` renders a `<RouterView />` slot
   * that the matched child fills. The native emit flattens the tree into
   * full-path leaf branches and wraps each leaf in its ancestor layout chain
   * via a content-closure (`Layout { Child() }` on Swift / `Layout { Child() }`
   * on Compose) — see `flattenRouteTree`. Child `path`s are relative segments
   * joined onto the parent (`/app` + `dashboard` → `/app/dashboard`); a child
   * whose path already starts with `/` is treated as already-absolute
   * (mirrors `@pyreon/router`'s fs-router nested-absolute-path handling).
   *
   * v1 supports literal (non-`:param`) 2-level nesting; deeper trees flatten
   * recursively but param-bearing nested paths conservatively bail (no value
   * source at the alias site), same discipline as redirects.
   */
  children?: RouteIR[]
  /**
   * Phase 3 — per-route data loader from `loader: () => <expr>` (or
   * `async () => <expr>`). The native emit wraps the matched component in a
   * runtime `PyreonRouteLoader(path:, load:)` host whose `.task` (Swift) /
   * `LaunchedEffect` (Compose) fires the loader ONCE on the route's appear
   * and stores the result via `router.setLoaderData(path, …)`, where the
   * already-shipped `useLoaderData<T>()` reads it. The store is guarded
   * (`loaderData[path] == nil`) so re-renders don't re-run the loader.
   *
   * v1 captures only a ZERO-PARAM arrow with an EXPRESSION body
   * (`() => fetchAll()` / `async () => 42`). A param-using loader
   * (`(ctx) => fetch(ctx.params.id)` — `ctx` has no value source in the
   * load closure yet) and block-body loaders leave `loader` undefined and
   * warn → the route emits with NO loader (the component still renders;
   * `useLoaderData()` returns nil). `ctx.params` threading + truly-async
   * `await` bodies are a later arc.
   */
  loader?: ExprIR
  /**
   * True when the route's `loader: (ctx) => …` body reads `ctx.params.*`
   * (lowered to `params["…"]`). The emitter must then bind `params` from
   * `matchPath(path, "/x/:id")` in the dispatch branch even when the
   * component prop itself doesn't use params.
   */
  loaderUsesParams?: boolean
}

/** One `beforeEnter` guard. */
export type RouteGuardIR =
  /** The expression of an inline arrow that reads no parameter, evaluated in the component that renders the route. */
  | { kind: 'expr'; expr: ExprIR }
  /** A file-level function, called with the path being entered, or with nothing when it takes no parameter. */
  | { kind: 'fn'; name: string; zeroArg?: boolean }

/**
 * Statement IR — sequence of operations inside a function body. The
 * existing parser walks Pyreon JSX components via top-level
 * VariableDeclaration / ReturnStatement; this adds the imperative
 * shape needed for TodoMVC's mutation functions (`addTodo`, `toggle`,
 * `remove`, `clearCompleted`).
 *
 * Kinds intentionally minimal for the immediate TodoMVC slice:
 * `let` (local const binding), `if` (with optional else), `return`,
 * and `expr` (call-expression as statement). Future expansions
 * (`for`, `while`, `try`) deliberately deferred.
 */
/** The assignments that both platforms have. The others (`**=`, `??=`) are written out: `x = x ** v`. */
export type AssignOp = '=' | '+=' | '-=' | '*=' | '/=' | '%='

export type StatementIR =
  /**
   * `const text = draft().trim()` — local binding inside a fn body.
   * `mutable` is set by `parseStatementBlock` when a later `assign`
   * statement in the SAME block reassigns this name — the emit then uses
   * `var` (Swift + Kotlin) instead of `let`/`val` so the reassignment
   * typechecks.
   */
  | {
      kind: 'let'
      name: string
      expr: ExprIR
      mutable?: boolean
      /**
       * The TS annotation when the source carries one. Needed because an EMPTY
       * collection literal carries no element type of its own: `const out:
       * Tick[] = []` emits `let out = []`, which Swift rejects ("empty
       * collection literal requires an explicit type") and Kotlin degrades to
       * `listOf()`. The annotation is the only place that element type exists.
       */
      declaredType?: TypeIR
      /** an ARRAY-literal local later changed in place (any array mutator: push, reverse, sort, …) — Kotlin must emit mutableListOf */
      methodMutated?: boolean | undefined
    }
  /**
   * `let out: string` — a DECLARATION with no initializer, assigned later
   * (typically once per branch of an `if`/`switch`). Ordinary TypeScript, and
   * previously DROPPED: the parser returned null for a declarator with no
   * `init`, so every later assignment referenced a name that was never
   * declared ("cannot find 'out' in scope" / "unresolved reference"), with no
   * warning. Distinct from `let` because there is no expression to emit, and
   * the ANNOTATION is not optional here — it is the only thing that says what
   * the variable's type is, so a declaration without one is warned and dropped
   * rather than guessed at.
   */
  | { kind: 'declare'; name: string; declaredType: TypeIR }
  /**
   * Reassignment of a plain local / member / index target:
   * `t = t + x`, `acc += 1`. Signals reassign via `.set()` (a call, the
   * `expr` kind), so a raw `AssignmentExpression` is ALWAYS a plain
   * (non-signal) reassignment. `op` is `=` or a compound (`+= -= *= /= %=`);
   * both Swift and Kotlin take these verbatim.
   */
  | { kind: 'assign'; target: ExprIR; op: string; value: ExprIR }
  /** `if (cond) { then } [else { else }]`. */
  | { kind: 'if'; cond: ExprIR; then: StatementIR[]; elseBody?: StatementIR[] }
  /** `return [expr]` — bare early-return uses `expr: undefined`. */
  | { kind: 'return'; expr?: ExprIR }
  /** Bare expression statement: `todos.set([...])`, `draft.set('')`. */
  | { kind: 'expr'; expr: ExprIR }
  /**
   * `while (cond) { … }` — Swift `while cond { … }` / Kotlin
   * `while (cond) { … }`. Multi-statement handler control-flow.
   */
  | { kind: 'while'; cond: ExprIR; body: StatementIR[]; label?: string }
  /**
   * `for (const item of iterable) { … }` — Swift `for item in iterable`
   * / Kotlin `for (item in iterable)`. Only the `const`/`let`
   * single-identifier binding form lowers; destructured / C-style `for`
   * fall through to warn-drop.
   */
  | { kind: 'for-of'; item: string; iterable: ExprIR; body: StatementIR[]; label?: string }
  /**
   * `break` / `continue` — plain or LABELED (`break outer`). Both targets
   * support loop labels natively: Swift `outer: for … { break outer }`,
   * Kotlin `outer@ for … { break@outer }`. Pre-fix these statements were
   * warn-DROPPED, which is a SEMANTIC mis-emit (the loop runs every
   * iteration where JS would exit/skip).
   */
  | { kind: 'break'; label?: string }
  | { kind: 'continue'; label?: string }
  /**
   * The canonical C-style count-loop `for (let i = 0; i < n; i++)` /
   * `i += k`, lowered to a native RANGE loop — Swift `for i in 0..<n`
   * (steps via `stride(from:to:by:)`), Kotlin `for (i in 0 until n)`
   * (steps via `step k`). Ranges keep `break`/`continue` semantics
   * intact (no while-desugar update-skip hazard). Non-canonical shapes
   * warn — they don't reach this IR.
   */
  | {
      kind: 'for-range'
      item: string
      from: ExprIR
      /** The source says that `from` is a whole number, whatever its type is: `Math.floor(x)` is a Double. */
      isWholeStart?: true
      to: ExprIR
      label?: string
      inclusive?: boolean
      /** A DESCENDING loop (`for (let i = n; i >= 0; i--)` / `i -= k`) — Swift `stride(by: -k)`, Kotlin `downTo`. */
      down?: boolean
      step?: ExprIR
      body: StatementIR[]
    }
  /**
   * `do { … } while (cond)` — Swift `repeat { … } while cond`, Kotlin
   * `do { … } while (cond)`. Pre-fix this warn-dropped the WHOLE loop,
   * leaving semantically wrong residue (the post-loop reads saw the
   * initial values).
   */
  | { kind: 'do-while'; cond: ExprIR; body: StatementIR[]; label?: string }
  /**
   * `switch (x) { case 'a': …; default: … }` — Swift `switch x { case
   * "a": … }` / Kotlin `when (x) { "a" -> { … } }`. Each entry groups
   * consecutive `case` labels (`tests`) that share one body; `tests: []`
   * is the `default` / `else` branch. Each body holds all that its case runs
   * (`switch-case.ts`): Swift and Kotlin don't fall through.
   */
  | {
      kind: 'switch'
      discriminant: ExprIR
      cases: { tests: ExprIR[]; body: StatementIR[] }[]
      /** A `break` stands where `when` of Kotlin cannot leave: a name that refuses the Android build (`Refusal`). */
      refusedOnAndroid?: ExprIR
    }
  /**
   * `throw new Error(message)` / `throw 'message'` (`message`), or a rethrow of
   * the enclosing `catch` binding (`throw e` → `rethrow: 'e'`). Kotlin throws a
   * native exception; Swift throws from a `do` body or a `throws` helper, and
   * where neither encloses it (an event handler) terminates the way an
   * uncaught Kotlin exception does — see `throw-lowering.ts`.
   */
  | {
      kind: 'throw'
      message?: ExprIR
      rethrow?: string
      /**
       * The thrown value IS the string (`throw 'plain'`), not an `Error` carrying it as its message. On the web
       * `String(e)` / `` `${e}` `` then reads `plain`, where an `Error` reads `Error: plain` — so the native error
       * value records which one it was and describes itself accordingly.
       */
      raw?: boolean
    }
  /**
   * `try { … } catch (e) { … } finally { … }`. `catchBody` is absent for a
   * `try/finally`; `catchParam` is absent for `catch { … }`.
   */
  | {
      kind: 'try'
      body: StatementIR[]
      catchParam?: string
      catchBody?: StatementIR[]
      finallyBody?: StatementIR[]
    }

/** Type annotation, parsed from `signal<T>(...)` generics. */
export type TypeIR =
  // `float: true` marks a fractional number (inferred from a non-integer
  // literal like `12.5`) → emits as Swift/Kotlin `Double`. Absent/false
  // → `Int` (PMTC's ergonomic default for counts/ids/indices). Additive:
  // every existing `kind: 'number'` check still matches.
  // `date: true` marks a `Date` — natively its epoch milliseconds, a `Double`, in every piece of logic
  // (date-lowering.ts); the mark only decides how a struct FIELD crosses JSON (as the web's ISO string,
  // date-json.ts). It is lost the moment a value is computed from it, as on the web (`d.getTime()` is a number).
  | { kind: 'number'; float?: boolean; date?: boolean }
  | { kind: 'string' }
  | { kind: 'boolean' }
  | { kind: 'array'; element: TypeIR }
  /** `Map<K, V>` → Swift `[K: V]` / Kotlin `MutableMap<K, V>`. */
  | { kind: 'map'; key: TypeIR; value: TypeIR }
  /** `Set<T>` → Swift `Set<T>` / Kotlin `MutableSet<T>`. */
  | { kind: 'set'; element: TypeIR }
  | { kind: 'object'; fields: { name: string; type: TypeIR }[] }
  | { kind: 'null' }
  /**
   * `optionalMember`: the `undefined` a `?` adds to a property whose declared type already admits `null`
   * (`x?: T | null`). Its nil is ONE native `T?` either way, so text keeps printing it as `null` (`optional-text.ts`),
   * while a schema reading the typed value still sees that it may be absent. Emitters ignore it; it is set nowhere else.
   */
  | { kind: 'undefined'; optionalMember?: true }
  /**
   * Union types — `string | number`, `Foo | null` (nullable), etc.
   * The branches are flat (no nested unions); the type mapper handles
   * the common nullable shapes (`T | null`, `T | undefined`) by
   * emitting Swift/Kotlin Optional / nullable types; mixed-type unions
   * (`string | number`) fall back to `Any` per target since neither
   * Swift nor Kotlin has a structural union primitive.
   */
  | {
      kind: 'union'
      branches: TypeIR[]
      /** Set on the return type of a helper that returns only nils: its name, so a refused read can say (nil-only.ts). */
      nilHelper?: string
    }
  /**
   * Named type reference — `Foo`, `MyInterface`. The Phase 0 parser
   * doesn't follow imports, so it can't resolve the referenced type.
   * The reference is preserved by name and emitted verbatim per target
   * (Swift / Kotlin both accept named type references resolved at
   * their respective compile time). Generic args (e.g. `Array<T>`)
   * propagate.
   */
  | { kind: 'typeRef'; name: string; args: TypeIR[] }
  /**
   * Function type — `(a: number, b: string) => boolean`. Captures
   * each parameter's name (when present in source) + type, and the
   * return type. Names are kept in IR for debugging + future use;
   * Swift / Kotlin function types are positional so the emitter
   * drops the names at emit time.
   */
  | { kind: 'function'; params: { name?: string; type: TypeIR }[]; returnType: TypeIR }
  /** `isVoid`: the source says `void`, so there is no value, and not one of a type that is not known. */
  | { kind: 'unknown'; isVoid?: true }

/** A name. What it stands for is on the node too: `bindingOf` (binding.ts). */
export interface IdentifierIR {
  kind: 'identifier'
  name: string
  readonly [BOUND]: Binding | undefined
}

/** `object.property` */
export interface MemberExprIR {
  kind: 'member'
  object: ExprIR
  property: string
  // Optional member access (`a?.b`). Swift/Kotlin both spell it `?.`.
  // The emit PROPAGATES `?.` to every access after the first optional
  // one in the chain (`a?.b.c` → `a?.b?.c`) — required for Kotlin
  // (a plain `.c` on a nullable is a type error) and valid for Swift.
  optional?: boolean
  /** For an export read off a namespace import (`P.Stack`). */
  readonly [BOUND]?: Binding | undefined
}

/** An element: what an element lowering claims and rewrites. What its tag stands for is on the node too: `bindingOf` (binding.ts). */
export interface JsxElementIR {
  kind: 'jsx-element'
  tag: string
  attrs: AttrIR[]
  children: ChildIR[]
  readonly [BOUND]: Binding | undefined
}

export type ExprIR =
  // `float: true` forces a numeric literal to emit as a Double even when
  // its value is integer-valued (`0` → `0.0`). Set by the reduce-seed
  // refinement post-pass when a reduce accumulates a Double column, so
  // the seed type matches (`reduce(0.0, …)` not `reduce(0, …)`). Additive
  // — absent/false renders the literal verbatim (the existing behaviour).
  //
  // `undefined: true` marks a `null` literal written as `undefined` in the source. Both targets have one nil, so every
  // emitter ignores it and prints the same nil; only a reader that must tell the web's two nils apart reads it (a
  // schema's `parse({ f: undefined })`, where `undefined` is an absent key and `null` a value). `moduleTag` hashes the
  // node without it, so no synthesized name moves.
  | { kind: 'literal'; value: string | number | boolean | null; float?: boolean; undefined?: true }
  | IdentifierIR
  /**
   * `f(args)` — a plain call, OR `f?.(args)` when `optional: true` (the
   * optional-call form: JS short-circuits to undefined if the callee is
   * nullish). Lowers to Swift `f?(args)` / Kotlin `f?.invoke(args)`.
   */
  | { kind: 'call'; callee: ExprIR; args: ExprIR[]; optional?: boolean }
  /**
   * The open expression: a plugin's own expression (`<receiver>.<method>(…)` its `methodCalls` recognizer, or a
   * call its `callExprs` recognizer, claimed), rendered and typed by the same plugin's `exprs[type]`. The compiler stamps `plugin`; `payload`
   * is JSON and `args` are the sub-expressions the plugin asked the parser for.
   */
  | { kind: 'ext-expr'; plugin: string; type: string; payload: ExtPayload; args: ExprIR[] }
  /**
   * `JSON.stringify(x)` → a native serialization of an Encodable/@Serializable
   * value. Swift `String(data: try! JSONEncoder().encode(x), …)`, Kotlin
   * `Json.encodeToString(x)`. `JSON.parse` is the `json-parse` kind below.
   */
  | { kind: 'json-stringify'; arg: ExprIR }
  /**
   * `JSON.parse(text)` with the result type the SOURCE names — `JSON.parse(s) as T`, `const x: T = JSON.parse(s)`,
   * or the `return` of a helper annotated `: T`. Natively a decode needs a static type, so `type` is undefined only
   * when none of those named one; the emitters then warn and decline. It THROWS, so it rides the try/throw lowering
   * exactly like a call to a throwing helper.
   */
  | { kind: 'json-parse'; arg: ExprIR; type?: TypeIR }
  /**
   * `await expr` — an awaited async-result call inside an `async` handler
   * (M4.5). The emitter unwraps to `await <expr>` (Swift) / `<expr>` (Kotlin
   * suspend calls carry no `await` keyword). Only meaningful inside an arrow
   * marked `async: true`, which the action emitters wrap in a `Task { … }`
   * (Swift) / `scope.launch { … }` (Kotlin) async scope.
   */
  | { kind: 'await'; expr: ExprIR }
  | MemberExprIR
  /**
   * Computed member access — `xs[i]`, `tasks[tasks.length - 1]`.
   * Swift arrays and Kotlin lists share the `xs[i]` subscript syntax,
   * so the emit is verbatim per target. Pre-PR-D, `computed: true`
   * MemberExpressions fell into the `member` case with
   * `property: undefined` — the emit produced `tasks.undefined`
   * (the broken shape the original tasks scaffold shipped).
   */
  /**
   * `xs[i]` — plain computed access (native index; OOB traps, the documented
   * simplification). `optional: true` = the `xs?.[i]` SAFE form: JS returns
   * undefined out-of-bounds, so it lowers to the guarded native idiom
   * (Swift `indices.contains ? xs[i] : nil` / Kotlin `getOrNull(i)`) and
   * infers `element | undefined` so `?? fallback` collapses.
   */
  | {
      kind: 'index'
      object: ExprIR
      index: ExprIR
      optional?: boolean
      /** An array-destructured element (`const [a] = xs`) — see `destructure-absence.ts`. */
      destructured?: boolean
      /**
       * The source tests this read for absence (`xs[i] ?? d`, `xs[i] === undefined`, or a `const v = xs[i]` whose
       * later uses do): on an ARRAY receiver it lowers like `optional` — see `indexReadsOptionally` in
       * `destructure-absence.ts`.
       */
      absenceTested?: boolean
    }
  /**
   * `new Map<K, V>()` / `new Set<T>()` / `new Set(seedArray)` — the two
   * supported collection constructors (the accumulator / dedup idioms).
   * `seed` is the optional Set-from-array argument. Other `new X()`
   * expressions stay the named unsupported warning.
   */
  | {
      kind: 'new-collection'
      collection: 'map' | 'set'
      keyType?: TypeIR
      valueType?: TypeIR
      elementType?: TypeIR
      seed?: ExprIR
      /**
       * Seeded `new Map([[k, v], …])` — scalar key/value pair entries. When
       * present the emit produces a native dict literal (`[k: v]` / `mutableMapOf(k to v)`)
       * instead of the empty constructor. `keyType`/`valueType` are inferred
       * from the first entry.
       */
      entries?: [ExprIR, ExprIR][]
      /**
       * `new Map(src.map((x) => [key, value]))` — the index-by idiom. `source`
       * is the iterated array, `param` the callback's element binding, and
       * `key` / `value` the two halves of the returned pair (evaluated with
       * `param` bound). Lowers to Swift `Dictionary(src.map { x in (k, v) },
       * uniquingKeysWith: { _, last in last })` / Kotlin
       * `src.associate { x -> k to v }.toMutableMap()` — both keep the LAST
       * value for a repeated key, as JS `Map` does. `keyType` / `valueType`
       * are set only when the construction carries generic arguments;
       * otherwise inference binds `param` to the source's element type.
       */
      pairsFrom?: { source: ExprIR; param: string; key: ExprIR; value: ExprIR }
      /**
       * `new Map(other)` — a copy of another map, the immutable-update idiom
       * (`const next = new Map(m()); next.set(k, v); m.set(next)`). Swift copies by value (`PyreonMap` is a
       * struct); Kotlin `.toMutableMap()` keeps the LinkedHashMap order. The emitters check that `copyOf` infers a
       * map and name the shape otherwise.
       */
      copyOf?: ExprIR
    }
  | {
      kind: 'binary'
      // Arithmetic + bitwise + exponent. Bitwise ops (`& | ^ << >>`) emit
      // verbatim on Swift / as infix functions on Kotlin. Exponent (`**`) has
      // no operator on either target → `pow(...)` (Double-domain) on both.
      op: '+' | '-' | '*' | '/' | '%' | '&' | '|' | '^' | '<<' | '>>' | '>>>' | '**'
      left: ExprIR
      right: ExprIR
    }
  /**
   * Template literal — `` `Hello ${name}!` ``. String interpolation is the
   * single most common out-of-subset expression (labels, formatted values).
   * Lowered to NATIVE string interpolation (Swift `"Hello \(name)!"`, Kotlin
   * `"Hello ${name}!"`) — NOT `+`-concat, because Swift's `+` does not coerce
   * a non-String interpoland (`"n=" + count` is a Swift type error), while
   * interpolation coerces any type on both targets. `quasis` are the COOKED
   * literal segments (escaped per-target at emit); `exprs` interleave between
   * them (`quasis.length === exprs.length + 1`). Tagged templates stay
   * warn-dropped (no native equivalent).
   */
  | { kind: 'template'; quasis: string[]; exprs: ExprIR[] }
  /**
   * Comparison + equality operators emit as-is on both Swift and Kotlin
   * (`==` / `!=` / `<` / `>` / `<=` / `>=`). Added in the Parser-A slice
   * because TodoMVC's filter conditionals (`t.id === id`, `filter() === 'active'`)
   * require them. Pyreon source uses `===` / `!==` which JS-evaluates
   * the same as `==` / `!=` for the value types Pyreon signals carry;
   * the emitter coalesces to the native target's `==` / `!=`.
   */
  | {
      kind: 'comparison'
      op: '==' | '!=' | '<' | '>' | '<=' | '>='
      left: ExprIR
      right: ExprIR
      /** Written `===` / `!==`: tells `null` from `undefined` (nil-only.ts). The emit is `==` / `!=` either way. */
      strict?: true
    }
  /**
   * Unary operators (Parser-B). TodoMVC uses `!t.done` in filter
   * callbacks. Both Swift and Kotlin support `!` / `-` / `+` as
   * prefix unary; the emitter passes them through verbatim.
   */
  /**
   * `'non-null'` is TypeScript's postfix `x!`. It is a type assertion with no runtime effect in JS, but natively an
   * optional must be unwrapped before a member is read, so the emitters force-unwrap (`x!` / `x!!`) when — and only
   * when — the argument's inferred type is optional; otherwise they emit the argument unchanged.
   */
  | { kind: 'unary'; op: '!' | '-' | '+' | '~' | 'non-null' | 'typeof'; argument: ExprIR }
  /**
   * Logical operators (Parser-C). TodoMVC uses `e.key === 'Enter' && addTodo()`
   * in the keyboard handler. Swift and Kotlin both have `&&` / `||` with
   * the same short-circuit semantics. JS's `??` (nullish coalescing) maps
   * differently per target but isn't in the TodoMVC slice — deferred.
   */
  | {
      kind: 'logical'
      op: '&&' | '||' | '??'
      left: ExprIR
      right: ExprIR
      /** A default in a pattern (`{ a = 1 }`): the web uses it for `undefined`, and keeps a `null`. */
      isPatternDefault?: true
    }
  /**
   * Ternary conditional (`cond ? a : b`). Both Swift and Kotlin have
   * the ternary form verbatim (Kotlin uses `if (cond) a else b` as the
   * idiomatic equivalent — same expression-form semantics). TodoMVC's
   * `toggle` uses this in the map callback.
   */
  | { kind: 'ternary'; cond: ExprIR; then: ExprIR; otherwise: ExprIR }
  /**
   * Post-increment / -decrement (`x++`, `x--`). JavaScript evaluates
   * to the OLD value while side-effect-incrementing. In Pyreon source
   * the common use is `someCounter++` in an array literal (TodoMVC:
   * `{ id: nextId++, ... }`). The emit on both Swift and Kotlin
   * degrades to `x + 1` for the value (Swift @State / Kotlin var don't
   * support `++` natively in expression position) — the side-effect
   * increment is lost. Phase 2 refines if needed.
   */
  /**
   * `x++` / `x--`, or `++x` / `--x` when `prefix`. In VALUE position the two differ: the postfix form yields the value
   * before the step, the prefix form the value after it. As a statement they are the same.
   */
  | { kind: 'update'; op: '++' | '--'; argument: ExprIR; prefix?: true; value?: undefined }
  /** `x = v`, `x += v` where the value is used (`const b = (i += 2)`): it assigns, then yields `x`. A statement is an `assign`. */
  | { kind: 'update'; op: AssignOp; argument: ExprIR; value: ExprIR }
  /**
   * Arrow function. A single-expression body (`() => count.set(1)`) or a
   * block body with exactly one expression/return statement lands in
   * `body` (the compact form — most accessor / `.update` / handler sites).
   * A block body with MULTIPLE statements (`() => { a.set(1); b.set(2) }`)
   * — common for event handlers doing several things — additionally
   * carries the full statement list in `stmts`; `body` is a sentinel
   * empty literal in that case. `emitSwiftAction` / `emitKotlinAction`
   * emit `stmts` as a multi-statement closure body; without it the
   * earlier parse silently kept only the FIRST statement.
   */
  | {
      kind: 'arrow'
      params: string[]
      /** Per-param TS annotations, index-aligned with `params`; undefined where unannotated. */
      paramTypes?: (TypeIR | undefined)[] | undefined
      /** the arrow's declared RETURN annotation, when written */
      returnAnnot?: TypeIR | undefined
      body: ExprIR
      stmts?: StatementIR[]
      async?: boolean
    }
  | JsxElementIR
  | { kind: 'jsx-fragment'; children: ChildIR[] }
  | { kind: 'array'; elements: ExprIR[]; elementType?: TypeIR }
  /**
   * Object literal with optional spread members. The classic shape is
   * `{ a: 1, b: 2 }` (zero spreads); G4 (TodoMVC walkthrough) adds the
   * partial-update form `{ ...t, done: !t.done }` — the spread carries
   * the existing fields, the explicit fields override.
   *
   * Spreads are emitted in source order; emit targets that support a
   * native copy-with-overrides shape (Kotlin data class `.copy()`,
   * Swift struct construction) consume the array. `spreads.length === 0`
   * is the canonical zero-spread case; the field is optional for
   * backward compat with pre-G4 IR consumers.
   */
  | {
      kind: 'object'
      /**
       * `afterSpreads` is how many SPREADS precede this field in source
       * order. The two arrays lost their relative order, which made
       * `{ a: 9, ...p }` and `{ ...p, a: 9 }` emit byte-identically while JS
       * answers `1` and `9` — see `spread-lowering.ts`. Absent means "order
       * unknown", which every non-parse constructor of this node implies and
       * which is read as "after all spreads" (the pre-existing behaviour).
       */
      fields: { name: string; value: ExprIR; afterSpreads?: number }[]
      spreads?: ExprIR[]
    }
  | { kind: 'paren'; inner: ExprIR }
  /**
   * Spread element in array literal (`[...todos(), newTodo]`) used by
   * TodoMVC's mutation functions. The emit on Swift becomes `todos +
   * [newTodo]` (immutable concat) — preserves the source's
   * value-semantics. Kotlin emit: `todos + listOf(newTodo)`.
   */
  | { kind: 'spread'; argument: ExprIR }

export type JsxFragmentIR = Extract<ExprIR, { kind: 'jsx-fragment' }>

export type AttrIR =
  /** Regular attribute: `each={items}`, `by={(i) => i.id}`, `when={visible}`. */
  | { kind: 'attr'; name: string; value: ExprIR }
  /** Event handler: `onClick={() => …}`. The 'on' prefix is stripped from `name`. */
  | { kind: 'event'; name: string; handler: ExprIR }
  /**
   * JSX spread attribute: `<Comp {...props} />` / `<Comp {...{a:1}} />`.
   * `argument` is the spread source. At emit, for a USER component the spread
   * expands to per-prop constructor args: an object-literal source expands its
   * own fields; an identifier/member source expands the TARGET component's
   * declared props, each sourced as `<argument>.<prop>`. Explicit sibling
   * attrs win (a spread prop they also set is skipped). Spreads onto
   * primitives have no native equivalent → warn-drop.
   */
  | { kind: 'spread'; argument: ExprIR }

export type ChildIR =
  /** Static text between JSX tags: `<Text>Hello</Text>`. */
  | { kind: 'text'; value: string }
  /** Interpolation: `<Text>{count}</Text>`. */
  | { kind: 'expr'; expr: ExprIR }

/**
 * String-literal union type alias emitted as a native enum. Source:
 *
 *   type Filter = 'all' | 'active' | 'completed'
 *
 * Swift emit:
 *
 *   enum Filter: String { case all, active, completed }
 *
 * Kotlin emit:
 *
 *   enum class Filter { all, active, completed }
 *
 * Pyreon's signal-based reactivity is structurally aligned with both
 * targets' enum primitives — using a native enum is strictly better
 * than emitting raw String (typesafe; pattern-match-able) AND lets the
 * compiler convert literal usages (`'all'` → `.all` on Swift) at the
 * use site. Closes gap G6 from `native-platforms-todomvc-walkthrough.md`.
 */
export interface EnumIR {
  /** Alias name from `type X = ...` declaration. */
  name: string
  /** Allowed values from the union branches (`'all'` → `'all'`). */
  cases: string[]
  /** Declared by another compiled file of the app (a type imported from a sibling `.tsx`): used, never DECLARED here. */
  external?: boolean
}

/**
 * Object-shape type alias emitted as a native struct / data class. Source:
 *
 *   type Todo = { id: number; text: string; done: boolean }
 *
 * Swift emit:
 *
 *   struct Todo { var id: Int; var text: String; var done: Bool }
 *
 * Kotlin emit:
 *
 *   data class Todo(var id: Int, var text: String, var done: Boolean)
 *
 * Closes the foundational Phase 2 gap surfaced by G5 #849's known
 * caveats: anonymous record types currently emit as labelled tuples,
 * blocking @AppStorage's Codable bridge (Swift) and rememberSaveable's
 * Parcelable/Saver requirements (Kotlin). Real structs let downstream
 * Phase 2 work add Codable conformance + Compose Savers.
 *
 * `var` fields (not `let` / `val`) so the G4 IIFE-copy pattern's tuple
 * mutation idiom — `{ var c = t; c.done = !t.done; return c }()` —
 * works structurally when `t` is upgraded from tuple to struct.
 * Kotlin's `data class .copy(done = ...)` doesn't need this but the
 * `var` default keeps the option open for direct field mutation.
 */
export interface StructIR {
  /** Alias name from `type X = ...` declaration. */
  name: string
  /** Object-type fields. */
  fields: { name: string; type: TypeIR }[]
  /**
   * Declared by an imported native runtime (the generated chart engine's
   * structs, `@pyreon/charts` native-plugin `engine-structs.ts`): used to TYPE object literals and
   * annotations, never DECLARED in the emit — the runtime already has it.
   */
  external?: boolean
}

/**
 * Module-level mutable binding emitted at file scope on the target.
 * Source:
 *
 *   let nextId = 1
 *   const APP_VERSION = '1.0.0'
 *
 * Swift emit:
 *
 *   private var nextId: Int = 1
 *   private let APP_VERSION: String = "1.0.0"
 *
 * Kotlin emit:
 *
 *   private var nextId: Int = 1
 *   private val APP_VERSION: String = "1.0.0"
 *
 * Phase 2 follow-up closing the "TodoMVC's `nextId` undefined in Swift
 * scope" gap surfaced by the post-Phase-2-trilogy typecheck. The TS
 * source's `let` declares a mutable binding; `const` declares immutable.
 * Pyreon convention preserves the mutability through to the target —
 * `let` → `var`/`var`, `const` → `let`/`val`.
 *
 * Type field: explicit annotation when source carries one, otherwise
 * `unknown` (target falls back to type-inference at compile time).
 */
export interface ModuleDeclIR {
  name: string
  /** `var` (TS `let`) or `let` (TS `const`). Preserves source mutability. */
  mutable: boolean
  /** Type annotation; `unknown` when source omits it. */
  type: TypeIR
  /** Initial-value expression. */
  initial: ExprIR
  /**
   * A module-scope `signal(initial)` (`kind: 'signal'`) or `computed(() => initial)` (`kind: 'computed'`, `initial`
   * being the computed's expression): the file's shared reactive state, emitted as a per-file observable singleton
   * and read / written through it everywhere (module-state.ts), never as a plain binding.
   */
  reactive?: { kind: 'signal' | 'computed' } | undefined
}

/** See `ParseResult.crossFile`. */
export interface CrossFileFacts {
  /** Value names this file exports, by their declared name. */
  exported: string[]
  /** Components a sibling declares that this file renders. */
  components: ComponentIR[]
  /** Plain module bindings a sibling exports that this file reads. */
  moduleDecls: ModuleDeclIR[]
  /** Helper functions a sibling exports that this file calls. */
  helperFns: Extract<DeclIR, { kind: 'function' }>[]
  /**
   * By name: the file that declares a helper or a shared item this file imports, for what an effect here reads through
   * it (`effect-deps.ts`). Absent when no component has an effect.
   */
  homes?: ReadonlyMap<string, EffectFile> | undefined
  /** The components above, and this file's own, that a route table anywhere in the build uses as a layout. */
  layouts: string[]
  /** By imported component: what its own file names inline prop shapes by. */
  shapeScopes: ReadonlyMap<string, ShapeScope>
}

/** What decides the names of a file's inline prop shapes: the first of a shape names it, structs before components. */
export interface ShapeScope {
  readonly structs: readonly StructIR[]
  readonly components: readonly ComponentIR[]
}

/**
 * A construct that cannot lower, recorded by the parse and raised by `raiseReachedRefusals` (refusals.ts) only when the
 * emit for the target being compiled reads one of `names`: a declined declaration, an import nothing declares natively,
 * the placeholder standing where a call could not build its request, or a plain helper that cannot be emitted. A read
 * inside `<Web>`, inside the other platform's escape hatch, or in a helper nothing emitted calls leaves it a warning.
 */
export interface Refusal {
  /** A read of any of these, as the outer binding, in the emitted code raises the refusal. */
  readonly names: readonly string[]
  /** Only reads inside this component count: the declaration is one of its locals. */
  readonly component?: string | undefined
  /** The error's first line, without the `[Pyreon] ` prefix. */
  readonly message: string
  /** Each cause, one line under the message. */
  readonly reasons: readonly string[]
  /** The one target that cannot say it. Undefined: none can. */
  readonly on?: TargetLanguage
}

export interface ParseResult {
  /** Decoded static import specifiers, collected from the parser's AST. */
  imports: string[]
  /** What the file's route guards read through its imports (`guard-reach.ts`), for `compiler.ts` to check there. */
  guardReads?: GuardReads
  components: ComponentIR[]
  /** String-literal-union type aliases lifted to native enums. */
  enums: EnumIR[]
  /** Object-shape type aliases lifted to native structs / data classes. */
  structs: StructIR[]
  /** Module-level mutable / immutable bindings emitted at file scope. */
  moduleDecls: ModuleDeclIR[]
  /**
   * File-scope items plugins own (see {@link ExtModuleItem}): declarations a plugin's `topLevel` recognizer
   * claimed, then the ones its expression recognizers synthesized. Emitted in plugin-declared slots beside the
   * core's own module items.
   */
  moduleItems: ExtModuleItem[]
  /**
   * Top-level pure-logic HELPER functions — a function that takes value
   * parameters and returns a non-JSX value (`function dbl(x: number) { return
   * x * 2 }`, L1 "shared pure logic" in `.agents/guides/multiplatform/README.md`). Emitted at file scope as a
   * Swift `func` / Kotlin `fun` (a sibling of enums / structs / stores, BEFORE
   * the component View structs so components + store methods can call them).
   * A GENERIC helper (`function first<T>(…)`) is NOT collected here — the IR
   * has no generic-parameter representation, so it stays a NAMED warning (see
   * `tryComponentFromTopLevel`). Distinct from function members (same
   * `DeclIR{kind:'function'}` shape, but those emit as CLASS methods on the
   * store singleton, these emit free at file scope).
   */
  helperFns: Extract<DeclIR, { kind: 'function' }>[]
  /**
   * Local name → the package and the export, for each function of a package that may have no lowering. A call of one that
   * survives into the output is named (`verbatimPyreonCallWarnings`).
   */
  aliasImports: Map<string, { source: string; imported: string }>
  /**
   * Local-name → source package for TYPES explicitly imported from a `@pyreon/*` package (`import type { X }` or
   * `import { type X }`). Remembered so a type that survives into the emitted Swift/Kotlin undeclared can be named
   * (see `verbatimPyreonTypeWarnings`); a type the plugin runtimes provide never reaches that check.
   */
  typeImports?: Map<string, { source: string; imported: string }>
  /**
   * What this file shares with the other files of the app (`module-index.ts`), filled in by the compiler after
   * parsing: the value names it EXPORTS (declared module-visible natively, so an importing file can reach them), and
   * the declarations its imports bind in compiled siblings (typed here exactly like same-file ones, never declared
   * here). A store or other shared module item a sibling declares arrives in `moduleItems`, marked `external`.
   */
  crossFile?: CrossFileFacts | undefined
  /** The author's names that the parse has as `ownName` (own-names.ts): each is an export of the framework too. */
  ownNames?: ReadonlySet<string> | undefined
  /** Constructs that cannot lower, raised per target only where the emit reaches them (see {@link Refusal}). */
  refusals?: Refusal[] | undefined
  /** Diagnostic messages produced during IR construction. */
  warnings: string[]
}

export interface TransformResult {
  /** Emitted source code for the target language. */
  code: string
  /** Diagnostic messages from the IR construction. */
  warnings: string[]
}

/**
 * A modifier in a parsed hotkey combo. `mod` is preserved rather than resolved:
 * the platform decides (Command on iOS, Ctrl on Android), and only the emitter
 * knows which platform it is.
 */
