/**
 * Code-shaped plugin lowering — a plugin RECOGNIZES a call, produces its own
 * declaration, and EMITS it on both targets, without the compiler core knowing
 * the library.
 *
 * Services (`services.ts`) are DATA: a hook that takes no arguments and lowers
 * to one container. Element lowerings (`element-lowering.ts`) own JSX tags. This
 * is the third piece: `const x = someHook(…)` where the lowering needs CODE —
 * read an argument, decline a shape it cannot lower, render per-target text.
 *
 *   - {@link CallRecognizer} (`CompilerPlugin.calls`, keyed by hook name) runs
 *     where the parser's hand-written by-name recognizers sit and returns the
 *     plugin's declaration, or `undefined` to DECLINE — the parser then
 *     continues down the same chain it always did, exactly as when a built-in
 *     branch declines.
 *   - {@link DeclEmitter} (`CompilerPlugin.decls`, keyed by declaration `type`)
 *     renders that declaration through the {@link EmitContext} facade.
 *
 * The declaration is the open `ext` {@link ExtDecl}: the core never switches
 * on a third-party `type`, it dispatches by `(plugin, type)`.
 */

import type { EmitContext, KotlinEmitContext } from './emit-context'
import type { ExtExprSpec } from './module-items'
import type { RequestIdentity, RequestOptions, ResolvedRequest } from './module-scan'
import type { SharedDeclaration } from './shared-declaration'
import type { ExprIR, ExtDecl, ExtPayload, StatementIR, TypeIR } from './types'

/** The call a recognizer is asked about. */
export interface CallSite {
  /** The hook / function name (after binding resolution, so an alias already reads as the canonical name). */
  readonly callee: string
  /** How many arguments the author passed. */
  readonly argCount: number
  /** True for `new Name(…)` — a recognizer that claims a constructor checks it. */
  readonly construct?: boolean | undefined
}

/**
 * The parser facade a {@link CallRecognizer} reads through. A plugin must not
 * import the parser (the boundary test enforces it), so this is everything it
 * can ask — each member delegates to an existing parse helper.
 */
export interface ParseContext {
  /** The binding the author wrote: `chart` in `const chart = createChartHandle()`. */
  readonly declName: string
  /** Object pattern supplied to a pattern-position recognizer. */
  readonly pattern?: AstNode | undefined
  /** Parse a callback with the compiler's parameter/default/body builder.
   * @example ctx.functionDeclaration('action', ctx.args[0]!)
   */
  functionDeclaration(
    name: string,
    node: AstNode,
  ): Extract<import('./types').DeclIR, { kind: 'function' }>
  /** Initial expression type before component inference is available.
   * @example ctx.initialType(ctx.expr(ctx.args[0]!))
   */
  initialType(expression: ExprIR): TypeIR
  /** Argument `index` when it is a string LITERAL, else `undefined` (a name, a template, a call, absent). */
  stringLiteralArg(index: number): string | undefined
  /** Report a limitation to the author, attributed to the declaration (the message is prefixed `Declaration <name>:`). */
  warn(message: string): void
  /** Report a limitation to the author exactly as written — for a recognizer whose messages already name the declaration. */
  report(message: string): void
  /**
   * The call's arguments exactly as written (ESTree nodes). A recognizer that
   * reads a literal config object walks these; {@link ParseContext.expr}
   * parses any sub-node the emitter should receive as an `ExprIR`.
   */
  readonly args: readonly AstNode[]
  /** The first generic type argument (`createFlow<Row>(…)`) parsed to a type; `{ kind: 'unknown' }` when none was written. */
  typeArg(): TypeIR
  /** Parse an AST node to the IR expression the emitters consume. */
  expr(node: AstNode): ExprIR
  /**
   * `node` with an identifier chain resolved through the file's static
   * initializers (`const nodes = [...]` → the array literal), else `node`.
   */
  resolveStatic(node: AstNode | undefined): AstNode | undefined
  /**
   * Like {@link ParseContext.resolveStatic}, with the names in a value from the top of the file as they are meant there: a
   * plain constant is put in its place, and the build stops at a name that the component has as well. For an object whose
   * values become code of the component (the options of a hook).
   */
  constantValue(node: AstNode | undefined): AstNode | undefined
  /** `node` with parentheses and TypeScript-only layers (`as`, `satisfies`, `!`) removed. */
  unwrap(node: AstNode | undefined): AstNode | undefined
  /** An object property's static key (`a`, `'a'`, `` `a` ``), or `undefined` for a computed one. */
  propKey(prop: AstNode | undefined): string | undefined
  /** True for a computed key that is not a static string (`{ [kind]: … }`). */
  hasDynamicKey(prop: AstNode | undefined): boolean
  /** The source text of a dynamic key, bracketed, for a warning (`[kind]`). */
  dynamicKeyText(prop: AstNode): string
  /**
   * Report that `prop`'s computed key is only known at runtime, so the entry cannot be read at compile
   * time (the compiler's own wording, so every plugin names the limit the same way). `where` is the
   * prefix, e.g. `createMachine declaration \`m\`: config`.
   */
  warnDynamicKey(prop: AstNode, where: string): void
  /** The statically-known string an argument denotes — a literal, or a module-scope `const` holding one — else `null`. */
  staticString(node: AstNode | null | undefined): string | null
  /** The statements of a function body (`{ … }`) parsed to IR, for a recognizer that carries a callback. */
  statements(block: AstNode): StatementIR[]
  /** Parse a callback through the same function builder as module and component helpers. */
  functionDeclaration(
    name: string,
    node: AstNode,
  ): Extract<import('./types').DeclIR, { kind: 'function' }>
  /** The first generic type argument of ANOTHER call node (`openEventStream<T>(…)`), `{ kind: 'unknown' }` when none was written. */
  typeArgOf(call: AstNode): TypeIR
  /** Plugin-owned memory for THIS file (see {@link ModuleScan.fileState}); namespace the key with the plugin name. */
  fileState<T>(key: string, init: () => T): T
  /**
   * Fail the compile: the construct cannot lower, and dropping it would build an app that does something else than the
   * web app (a request never sent, a handler that does nothing). `message` becomes an ERROR, followed by every warning
   * this hook reported first (the reason): `transform` throws it, `pyreon-native check` exits non-zero and `build` stops.
   * Prefer a warning only where the native app stays correct without the construct.
   */
  fail(message: string): never
  /** Requests plugins can resolve from a call of a binding they recorded (see `CompilerPlugin.requestSources`). */
  readonly requests: {
    has(name: string): boolean
    resolve(name: string, arg: AstNode | undefined, options: RequestOptions): ResolvedRequest | null
    /** The declared method and path parameters of `name` (see `RequestSource.identity`), or `null`. */
    identity(name: string): RequestIdentity | null
  }
  /**
   * Record that `type` is the decode type of a request whose `response` names a same-module schema,
   * so the schema's number fields can refine the type's `Int`/`Double` fields once the structs exist.
   */
  recordDecode(type: TypeIR, response: ResolvedRequest['response']): void
}

/** An ESTree node as the parser produced it. A plugin reads it structurally. */
export type AstNode = { readonly type: string; readonly [key: string]: unknown }

/**
 * What a recognizer returns. The compiler stamps the owning `plugin` and the
 * binding `name` on it, so a plugin cannot mis-attribute a declaration or
 * claim another plugin's `type`.
 */
export interface ExtDeclSpec {
  /** A key of the owning plugin's `decls`. */
  readonly type: string
  /** JSON data for the emitter; defaults to `{}`. */
  readonly payload?: ExtPayload | undefined
}

/**
 * A call that is a plain SIGNAL: the core builds the `signal` declaration (reads, writes, `.update`, type inference and
 * struct synthesis are all its own), and the plugin only says which argument holds the initial value and whether the
 * signal outlives the process. See `signal-persistence.ts`.
 */
export interface SignalSpec {
  /** The call argument holding the initial value; absent, the initial is `0` exactly as for `signal()`. */
  readonly initial?: AstNode | undefined
  /**
   * Persist the signal across launches under this compile-time key. Rendered by the loaded plugin's
   * `persistence`; omit for a signal that lives and dies with the process (a session or memory store).
   */
  readonly persistKey?: string | undefined
}

/** A recognizer's verdict for a call that is a plain signal (see {@link SignalSpec}). */
export interface SignalDeclSpec {
  readonly signal: SignalSpec
}

/**
 * A recognizer's verdict for a call that is a plain COMPUTED: the core declares it (a `computed` read like any other — no
 * parentheses, typed from the expression) around the plugin's own expression, which its `exprs` emitter renders and types.
 */
export interface ComputedDeclSpec {
  readonly computed: ExtExprSpec
}

/** A setup binding whose reads substitute a plugin-supplied expression without emitting a declaration. */
export interface AliasDeclSpec {
  readonly alias: ExprIR
}

/** Every verdict a declaration recognizer may give, besides declining (`undefined`) or claiming without declaring (`null`). */
export type DeclVerdict = ExtDeclSpec | SignalDeclSpec | ComputedDeclSpec | AliasDeclSpec

/**
 * Returns the declaration, `undefined` to DECLINE (the parser falls through to the rest of its chain, as if
 * the plugin were absent), or `null` to CLAIM the call without declaring anything: the recognizer reported why
 * the call cannot lower, and the binding must not fall through to a generic emit that would reference a symbol
 * neither target has.
 */
export type CallRecognizer = (call: CallSite, ctx: ParseContext) => DeclVerdict | undefined | null

/** The call a {@link DeclCallRecognizer} is asked about: the right-hand side of a `const x = <call>` declaration. */
export interface DeclCallSite {
  /** The callee as written (`rx.filter`, `keep`): the recognizer matches it against what its scan recorded. */
  readonly callee: AstNode
  readonly args: readonly AstNode[]
}

/**
 * Recognize a declaration by the SHAPE of its callee rather than a hook name — for a call whose callee is whatever local name
 * the file imported it as (`const active = rx.filter(todos, p)`, `const b = keep(todos, p)`), which no registry can key by
 * name without claiming every `filter` in the app. Verdicts as {@link CallRecognizer}; `undefined` declines and the parser
 * continues down its chain, `null` claims the declaration without declaring anything. Called for every call declaration once a
 * plugin registers one, so the first check must be cheap.
 */
export type DeclCallRecognizer = (
  site: DeclCallSite,
  ctx: ParseContext,
) => DeclVerdict | undefined | null

/** A constructor used in a component declaration, with its complete expression node. */
export interface DeclConstructSite extends DeclCallSite {
  readonly node: AstNode
}

/**
 * Opt in to recognizing `const x = new PackageClass(...)` by callee shape.
 * Constructor sites never reach existing `declCalls` recognizers. Verdicts and
 * declaration emission follow the same contract as {@link DeclCallRecognizer}.
 */
export type DeclConstructRecognizer = (
  site: DeclConstructSite,
  ctx: ParseContext,
) => DeclVerdict | undefined | null

/** Renders one declaration type on each target. */
/**
 * What a declaration contributes to its component's lifecycle. Both are
 * optional; a declaration with neither is pure state.
 */
export interface DeclLifecycle {
  /**
   * Swift attaches a mount-time modifier (`.task`) to its host view, and
   * SwiftUI ties that task to the host's IDENTITY. A body that is a transparent
   * conditional re-identifies on every state flip and the task restarts forever,
   * so a component carrying such a declaration wraps its body in a concrete
   * stable container. Set it when the declaration's emit appends a mount-time
   * modifier.
   */
  readonly stableHost?: boolean | undefined
  /**
   * Emit this declaration's lines AFTER the compiler's own lifecycle modifiers, ordered by this
   * number (then by declaration order) across every plugin. A declaration without it is emitted
   * in declaration order before them. It exists so a moved lifecycle keeps the position it had.
   */
  readonly tailOrder?: number | undefined
  /**
   * Emit this declaration's lines where the compiler wires a state container to the component's own inputs,
   * ordered by this number (then by declaration order): on SwiftUI after the hotkey modifiers and before the
   * platform-service lifecycle, on Compose after the form wiring and before the timers. A container whose source
   * and sinks are closures over the component's own state binds them there, because a property initializer cannot
   * capture `self`. A declaration with neither `midOrder` nor `tailOrder` is emitted in declaration order, first.
   */
  readonly midOrder?: number | undefined
  /** Before component timers/mount hooks, after declarations are available; ordered across plugins. */
  readonly earlyOrder?: number | undefined
  /** Swift modifier lines (`.onDisappear { x.dispose() }`) appended after the component's view body. */
  swift?(decl: ExtDecl, ctx: EmitContext): readonly string[]
  /** Compose effect lines (`DisposableEffect(x) { … }`) appended to the component body, after mount effects. */
  kotlin?(decl: ExtDecl, ctx: KotlinEmitContext): readonly string[]
}

/**
 * What the compiler reads off a declaration's type to INFER an expression's type.
 * Without it a member read on a plugin's container is `unknown`, which the emitters
 * treat conservatively (no optional unwrapping, no numeric coercion).
 */
export interface DeclTyping {
  /**
   * The type of the BARE zero-argument call `<binding>()` of a {@link DeclEmitter.callable} declaration — `tags()` on a
   * `useUrlState('tags', ['a'])`. Without it that call is `unknown`, and a method chained onto it (`tags().length`,
   * `tags().map(…)`) lowers without the receiver's type: Swift needs `.count` where the web says `.length`. Return
   * `undefined` for a binding whose reads need no typing — a scalar interpolates through `callAsFunction` regardless.
   */
  value?(decl: ExtDecl): TypeIR | undefined
  /** The type of the zero-argument CALL read `<binding>.<property>()` (the web's signal-read shape), or `undefined`. */
  callRead?(decl: ExtDecl, property: string): TypeIR | undefined
  /**
   * The type of the PROPERTY read `<binding>.<property>` (the native shape), or `undefined`. A member that may be absent is
   * returned as a nullable union — which is what makes both emitters wrap its interpolation and lower a truthiness test on it
   * to a nil test.
   */
  member?(decl: ExtDecl, property: string): TypeIR | undefined
  /**
   * The type a METHOD call on the container returns (`secrets.read('k')`, `db.get(c, id)`), or `undefined`. A method whose
   * runtime return is optional is returned as a nullable union, so a local seeded from it classifies for the optional-condition
   * lowering (`if (token) { … }`) instead of emitting a bare optional as a condition.
   */
  methodReturn?(decl: ExtDecl, method: string): TypeIR | undefined
  /**
   * The runtime types that this container hands out (`typeRef`s named `name`, a marker of a map) and how a member of a value
   * of one is typed, wherever the value is by then: a local, the parameter of a callback.
   */
  resultTypes?: readonly RuntimeValueType[]
}

/** How the members of a value of the runtime type `name` are typed, from its type arguments. */
export interface RuntimeValueType {
  readonly name: string
  member(args: readonly TypeIR[], property: string): TypeIR | undefined
}

/** The conditions `<Suspense>` / `<ErrorBoundary>` OR over, as target text. */
export interface AsyncState {
  /** True while the declaration's request is pending (`q.isPending`). */
  readonly pending: string
  /** True when it failed (`q.error != nil`). */
  readonly error: string
}

/**
 * What a declaration contributes to its component's generated SwiftUI `init()`. A `@State` property initializer cannot
 * reference another property (a synced signal's initializer names the doc), so a container that must be built from
 * its siblings is declared TYPED with no initializer and seeded here. The compiler writes the `init(…)` header (the
 * component's props, as the memberwise init would take them) and their assignments, then every contribution in
 * `order` (then declaration order), then the closing brace. Compose has no equivalent: its `remember {}` blocks run
 * sequentially, so a declaration can name an earlier one directly.
 */
export interface DeclSwiftInit {
  /** Where among the plugin declarations' init lines this one lands (lower first): a doc before the signals that name it. */
  readonly order: number
  /**
   * Why the optional-slot initializers cannot coexist with the generated `init()` — the clause the "its optional render
   * props are emitted as required" warning gives (`its synced state already needs a generated init() that seeds it, …`).
   */
  readonly optionalSlotReason: string
  /** The init body lines for `decl` (unindented — the compiler indents them). */
  lines(decl: ExtDecl, ctx: EmitContext): readonly string[]
}

/** A container-owned expression used as a native field binding. */
export interface DeclValueBinding {
  swift(value: ExprIR, decl: ExtDecl, ctx: EmitContext): string | undefined
  kotlin(
    value: ExprIR,
    decl: ExtDecl,
    ctx: EmitContext,
  ): { readonly value: string; readonly onChange: string } | undefined
}

export interface DeclEmitter {
  /** Wrap the component root once for this declaration type; next emits the previous wrapper at the requested indentation.
   * @example root: { kotlin: (_decls, ctx, next) => next(ctx.indent) }
   */
  readonly root?:
    | {
        readonly swift?: (
          decls: readonly ExtDecl[],
          ctx: EmitContext,
          next: (indent: number) => string,
        ) => string
        readonly kotlin?: (
          decls: readonly ExtDecl[],
          ctx: EmitContext,
          next: (indent: number) => string,
        ) => string
      }
    | undefined

  /** A declaration that contributes only lifecycle statements has no stored-property text. */
  readonly lifecycleOnly?: boolean | undefined
  /** Shared environment reads used by canonical style and provider emission. */
  readonly usesColorScheme?: boolean | undefined
  readonly usesSizeClass?: boolean | undefined
  /** Omit the synthetic binding from a previously nameless declaration's legacy hash. */
  readonly legacyName?: boolean | undefined
  /** A field value rooted at this declaration. Return undefined to keep the normal controlled-field path. */
  readonly valueBinding?: DeclValueBinding | undefined
  /** Describe a For row over this container's source expression. The core supplies the plugin and row name. */
  iteration?(source: ExprIR, decl: ExtDecl): ExtDeclSpec | undefined

  /**
   * The binding is CALLABLE (`q()` through Swift's `callAsFunction` / Kotlin's `operator invoke`): a zero-argument call
   * of it keeps its parentheses and a bare reference as an event handler is called, where an unknown identifier's
   * zero-argument call reads as a property (`count()` → `count`).
   */
  readonly callable?: boolean | undefined
  /**
   * The declaration reads the active router (a search parameter, a path): on SwiftUI the View needs the router in
   * its environment (`@Environment(\.pyreonRouter)`). Compose reads `LocalPyreonRouter.current` directly and needs
   * nothing.
   */
  readonly usesRouter?: boolean | undefined
  /**
   * On Compose the binding is a plain value, read again each time the component runs (`val scheme = …`), not state. Code
   * kept across runs (a `remember` block) holds the first value it saw, so a lowering that puts a callback there asks
   * for this (`ComponentInfo.reads`).
   */
  readonly snapshot?: boolean | undefined
  /**
   * The declaration at the top level of a file (`export const i18n = createI18n(…)`): one instance that every component
   * reads, in this file and in those that import it. Without it such a call lowers in a component only.
   */
  readonly shared?: SharedDeclaration | undefined
  /** What stands for everything the container answers, for an effect that asks it something. */
  readonly state?: ContainerState | undefined
  /** Lifecycle contributions of this declaration type. */
  readonly lifecycle?: DeclLifecycle | undefined
  /** Lines this declaration seeds in the component's generated SwiftUI `init()` (see {@link DeclSwiftInit}). */
  readonly swiftInit?: DeclSwiftInit | undefined
  /** How expressions over this declaration's container are typed. */
  readonly typing?: DeclTyping | undefined
  /**
   * Marks the declaration as an ASYNC SOURCE: a component's `<Suspense>` shows its fallback
   * while ANY source is pending, and `<ErrorBoundary>` while ANY has failed. Read in declaration
   * order, after the core's own sources.
   */
  readonly asyncState?:
    | {
        swift(decl: ExtDecl, ctx: EmitContext): AsyncState
        kotlin(decl: ExtDecl, ctx: EmitContext): AsyncState
      }
    | undefined
  /** One declaration line (or lines, joined with a newline). */
  swift(decl: ExtDecl, ctx: EmitContext): string
  /** One line, or several (joined with the same newline-and-indent a built-in multi-line declaration uses). */
  kotlin(decl: ExtDecl, ctx: EmitContext): string | readonly string[]
  /**
   * Only the compiler's own built-ins need this: the `kind` the declaration was
   * called before it became an `ext` one. `moduleTag` (the hash that names
   * synthesized structs) hashes it as `{ kind: legacyKind, name, ...payload }`,
   * which keeps emitted names byte-identical to before the move. A new plugin
   * has no prior output to preserve and omits it.
   */
  readonly legacyKind?: string | undefined
}

/**
 * The one value all answers of a container follow: `state` for `door()`, `door.matches('open')` and `door.can('CLOSE')`.
 * An effect that asks the container anything runs again when it changes.
 */
export interface ContainerState {
  /** A property of the container on both targets, a string. */
  readonly property: string
  /** The methods that change it, and read nothing. */
  readonly changedBy?: readonly string[] | undefined
}

/**
 * A call EXPRESSION a plugin claims: `<receiver>.<method>(…)` where `<receiver>`
 * is a binding declared by one of THIS plugin's `ext` declarations
 * (`chart.dispatch({ … })` for `const chart = createChartHandle()`).
 */
export interface MemberCallSite {
  /** The declaration the receiver names — always one of the claiming plugin's own. */
  readonly receiver: ExtDecl
  /** The method name (the key it was registered under). */
  readonly method: string
  readonly args: readonly ExprIR[]
}

/**
 * How a plugin lowers its receiver's member calls. Each target returns the
 * expression text, or `undefined` to DECLINE (the call then continues down the
 * generic path exactly as if the plugin were absent).
 */
export interface MemberCallLowering {
  swift(call: MemberCallSite, ctx: EmitContext): string | undefined
  kotlin(call: MemberCallSite, ctx: EmitContext): string | undefined
}

export interface RegisteredCall {
  readonly recognizer: CallRecognizer
  /** The plugin that claimed the hook name. */
  readonly owner: string
  /** Import specifiers the owner serves (`CompilerPlugin.modules`), when it declared any. */
  readonly modules?: readonly string[] | undefined
}

/** One compiler instance's call recognizers and declaration emitters. */
export interface CallRegistry {
  /** Hook name → recognizer + owner. */
  readonly intrinsicCalls: ReadonlyMap<
    string,
    {
      readonly operation: 'signal' | 'computed'
      readonly owner: string
      readonly modules?: readonly string[] | undefined
    }
  >
  readonly calls: ReadonlyMap<string, RegisteredCall>
  readonly statementCalls: ReadonlyMap<string, RegisteredCall>
  readonly patternCalls: ReadonlyMap<string, RegisteredCall>
  /** Every claimed hook name. */
  readonly names: ReadonlySet<string>
  /** Declaration recognizers keyed by callee shape, in plugin order. */
  readonly declCalls: readonly { readonly owner: string; readonly recognize: DeclCallRecognizer }[]
  /** Constructor recognizers, explicitly opted in and isolated from call-only hooks. */
  readonly declConstructs: readonly {
    readonly owner: string
    readonly recognize: DeclConstructRecognizer
  }[]
  /** Callee name → the plugin that declared it `tier2Calls` (a call it ships no lowering for; see `CompilerPlugin.tier2Calls`). */
  readonly tier2Calls: ReadonlyMap<string, string>
  /** Plugin name → declaration type → emitter. */
  readonly emitters: ReadonlyMap<string, ReadonlyMap<string, DeclEmitter>>
  /** The emitter for `(plugin, type)`, or `undefined`. */
  emitter(plugin: string, type: string): DeclEmitter | undefined
  /** Method name → owning plugin → member-call lowering. Looked up by method name first, so a call with no claimant costs one `Map.get`. */
  readonly memberCalls: ReadonlyMap<string, ReadonlyMap<string, MemberCallLowering>>
}

type CallPlugin = {
  readonly name: string
  readonly modules?: readonly string[] | undefined
  readonly intrinsicCalls?: Readonly<Record<string, 'signal' | 'computed'>> | undefined
  readonly calls?: Readonly<Record<string, CallRecognizer>> | undefined
  readonly statementCalls?: Readonly<Record<string, CallRecognizer>> | undefined
  readonly patternCalls?: Readonly<Record<string, CallRecognizer>> | undefined
  readonly declCalls?: DeclCallRecognizer | undefined
  readonly declConstructs?: DeclConstructRecognizer | undefined
  readonly tier2Calls?: readonly string[] | undefined
  readonly decls?: Readonly<Record<string, DeclEmitter>> | undefined
  readonly memberCalls?: Readonly<Record<string, MemberCallLowering>> | undefined
}

/**
 * Build the registry from every plugin's `calls` and `decls`, in plugin order.
 * Throws when a hook name is claimed by two plugins (the winner would depend on
 * plugin order, which the app cannot see) and names both owners. A `(plugin,
 * type)` pair cannot collide: the plugin NAME is the namespace, and a duplicate
 * plugin name is already a load-time error.
 *
 * @example
 * createCallRegistry([{ name: '@acme/toy', calls: { createToy: () => ({ type: 'toy' }) }, decls: { toy } }])
 */
export function createCallRegistry(plugins: readonly CallPlugin[]): CallRegistry {
  const intrinsicCalls = new Map<
    string,
    { operation: 'signal' | 'computed'; owner: string; modules?: readonly string[] | undefined }
  >()
  const calls = new Map<string, RegisteredCall>()
  const statementCalls = new Map<string, RegisteredCall>()
  const patternCalls = new Map<string, RegisteredCall>()
  const owners = new Map<string, string>()
  const emitters = new Map<string, ReadonlyMap<string, DeclEmitter>>()
  const memberCalls = new Map<string, Map<string, MemberCallLowering>>()
  const declCalls: { owner: string; recognize: DeclCallRecognizer }[] = []
  const declConstructs: { owner: string; recognize: DeclConstructRecognizer }[] = []
  const tier2Calls = new Map<string, string>()
  for (const plugin of plugins) {
    for (const [name, operation] of Object.entries(plugin.intrinsicCalls ?? {})) {
      const existing = owners.get(name)
      if (existing !== undefined)
        throw new Error(
          `[Pyreon] intrinsic call "${name}" is claimed by both "${existing}" and "${plugin.name}".`,
        )
      owners.set(name, plugin.name)
      intrinsicCalls.set(name, {
        operation,
        owner: plugin.name,
        ...(plugin.modules !== undefined ? { modules: plugin.modules } : {}),
      })
    }
    if (plugin.declCalls !== undefined)
      declCalls.push({ owner: plugin.name, recognize: plugin.declCalls })
    if (plugin.declConstructs !== undefined)
      declConstructs.push({ owner: plugin.name, recognize: plugin.declConstructs })
    for (const callee of plugin.tier2Calls ?? [])
      if (!tier2Calls.has(callee)) tier2Calls.set(callee, plugin.name)
    // A method name may be claimed by several plugins: the RECEIVER decides, because a plugin only ever sees
    // calls on a binding one of its own declarations created. Two plugins cannot collide on `(method, receiver)`.
    for (const [method, lowering] of Object.entries(plugin.memberCalls ?? {})) {
      const memberOwners = memberCalls.get(method) ?? new Map<string, MemberCallLowering>()
      memberOwners.set(plugin.name, lowering)
      memberCalls.set(method, memberOwners)
    }
    for (const [entries, registry] of [
      [plugin.calls, calls],
      [plugin.statementCalls, statementCalls],
      [plugin.patternCalls, patternCalls],
    ] as const) {
      for (const [hook, recognizer] of Object.entries(entries ?? {})) {
        const existing = owners.get(hook)
        if (existing !== undefined && existing !== plugin.name) {
          throw new Error(
            `[Pyreon] call "${hook}" is claimed by both "${existing}" and "${plugin.name}". A call has exactly one owner — remove one of the two plugins from this app.`,
          )
        }
        if (intrinsicCalls.has(hook)) {
          throw new Error(
            `[Pyreon] Plugin "${plugin.name}" cannot claim "${hook}" as both an intrinsic and a declaration call.`,
          )
        }
        owners.set(hook, plugin.name)
        registry.set(hook, {
          recognizer,
          owner: plugin.name,
          ...(plugin.modules !== undefined ? { modules: plugin.modules } : {}),
        })
      }
    }
    if (plugin.decls !== undefined) {
      emitters.set(plugin.name, new Map(Object.entries(plugin.decls)))
    }
  }
  return Object.freeze<CallRegistry>({
    calls,
    intrinsicCalls,
    statementCalls,
    patternCalls,
    names: new Set(owners.keys()),
    declCalls: Object.freeze(declCalls),
    declConstructs: Object.freeze(declConstructs),
    tier2Calls,
    emitters,
    emitter: (plugin, type) => emitters.get(plugin)?.get(type),
    memberCalls,
  })
}

export const isJson = (value: unknown, seen: Set<object>): boolean => {
  if (value === null) return true
  switch (typeof value) {
    // `undefined` survives `structuredClone` and is how the IR itself spells an absent slot (an
    // untyped lambda parameter's `paramTypes[i]`), so a payload embedding an `ExprIR` carries it.
    case 'undefined':
    case 'string':
    case 'boolean':
      return true
    case 'number':
      return Number.isFinite(value)
    case 'object': {
      if (seen.has(value)) return false
      seen.add(value)
      const ok = Array.isArray(value)
        ? value.every((entry) => isJson(entry, seen))
        : Object.getPrototypeOf(value) === Object.prototype &&
          Object.values(value).every((entry) => isJson(entry, seen))
      seen.delete(value)
      return ok
    }
    default:
      return false
  }
}

/**
 * Turn a recognizer's result into the stamped declaration. Fails loudly (naming
 * the plugin) when the `type` has no emitter or the payload is not JSON — both
 * would otherwise surface far away, as a missing declaration or as a
 * `structuredClone` error in a later pass.
 */
export function stampExtDecl(
  registry: CallRegistry,
  owner: string,
  name: string,
  spec: ExtDeclSpec,
): ExtDecl {
  if (registry.emitter(owner, spec.type) === undefined) {
    throw new Error(
      `[Pyreon] Plugin "${owner}" recognized a declaration of type "${spec.type}" but declares no \`decls.${spec.type}\` emitter.`,
    )
  }
  const payload = spec.payload ?? {}
  if (!isJson(payload, new Set())) {
    throw new Error(
      `[Pyreon] Plugin "${owner}" declaration "${spec.type}" has a payload that is not JSON (functions, NaN, class instances and cycles are refused) — the compiler clones its IR between passes.`,
    )
  }
  return { kind: 'ext', plugin: owner, type: spec.type, name, payload }
}

/** Render an `ext` declaration on `target`, through its owner's emitter. */
export function emitExtDecl(
  registry: CallRegistry,
  decl: ExtDecl,
  target: 'swift' | 'kotlin',
  ctx: EmitContext,
): string {
  const emitter = registry.emitter(decl.plugin, decl.type)
  if (emitter === undefined) {
    throw new Error(
      `[Pyreon] declaration "${decl.type}" of plugin "${decl.plugin}" has no emitter in this compiler — the plugin that recognized it is not loaded here.`,
    )
  }
  if (target === 'swift') return emitter.swift(decl, ctx)
  const out = emitter.kotlin(decl, ctx)
  return typeof out === 'string' ? out : out.join('\n  ')
}

/**
 * Lower `call` through the plugin that owns its receiver, or return `undefined`
 * (the common case: not a member call, no plugin claims the method name, the
 * receiver is not a plugin declaration, or the plugin declined).
 */
export function lowerMemberCall(
  registry: CallRegistry,
  call: Extract<ExprIR, { kind: 'call' }>,
  target: 'swift' | 'kotlin',
  receiverOf: (name: string) => ExtDecl | undefined,
  ctx: () => EmitContext,
): string | undefined {
  const callee = call.callee
  if (callee.kind !== 'member' || callee.object.kind !== 'identifier') return undefined
  const owners = registry.memberCalls.get(callee.property)
  if (owners === undefined) return undefined
  const receiver = receiverOf(callee.object.name)
  if (receiver === undefined) return undefined
  const lowering = owners.get(receiver.plugin)
  if (lowering === undefined) return undefined
  const site: MemberCallSite = { receiver, method: callee.property, args: call.args }
  return lowering[target](site, ctx())
}
