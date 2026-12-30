/**
 * File-level parse seams for plugins that own FACTS other code reads.
 *
 * A library such as `@pyreon/http` declares bindings at the top of a file
 * (`const api = createHttp(…)`, `const getUser = api.endpoint(…)`) that emit
 * nothing themselves but decide what a hook elsewhere in the file lowers to. Two
 * seams carry that without the compiler knowing the library:
 *
 *   - {@link ModuleScanner} (`CompilerPlugin.scanModule`) — a pre-pass over the
 *     program's top-level nodes, run before any declaration is parsed. It keeps
 *     what it learns in `fileState`, may make the core SKIP a top-level
 *     declaration (metadata that must not reach the emitters), and may mark an
 *     import as consumed by lowering so the "has NO native lowering" warning is
 *     not printed above code that does lower.
 *   - {@link RequestSource} (`CompilerPlugin.requestSources`) — turns a call of a
 *     binding the plugin recorded (`getUser({ params })`) into a concrete
 *     request. The core's `useFetch` and any other plugin's hook read it through
 *     `ParseContext.requests`, so a fact crosses plugins with no package edge.
 */

import type { AstNode, ParseContext } from './call-lowering'
import type { DeclIR, ExprIR, ExtModuleItem, JsxElementIR, JsxFragmentIR } from './types'

/** What a scanner may read and record while the file's top level is walked. */
export interface ModuleScan {
  /** The whole program node. */
  readonly program: AstNode
  /** The program's top-level statements. */
  readonly body: readonly AstNode[]
  /** The file's source text (for messages that quote a span). */
  readonly source: string
  /** Whether this identifier reference resolves to the named value import, accounting for lexical shadows. */
  isImportedReference(node: AstNode, module: string, imported: string): boolean
  /** The statically-known string an argument denotes — a literal, or a module-scope `const` holding one — else `null`. */
  staticString(node: AstNode | null | undefined): string | null
  /** A named import owned by a constant provider, including unresolved vocabulary entries. `node` is one of the file: an import has its package's name there, also when the author gave it another. */
  constant(
    node: AstNode,
  ):
    | { readonly module: string; readonly name: string; readonly value: string | undefined }
    | undefined
  /** Plugin-owned memory for THIS file. Namespace the key with the plugin name; the core never reads it. */
  fileState<T>(key: string, init: () => T): T
  /** Make the core skip every top-level node for which `skip` is true (a declaration that is metadata only). */
  skipTopLevel(skip: (node: AstNode) => boolean): void
  /** Mark `name` imported from `module` (`'*'`: from any module) as consumed by lowering, so it draws no "has NO native lowering" warning. */
  lowered(module: string, name: string): void
  /** A read of what the file declares or imports as `name` at its top level (the callee of an `aliasFactory`). */
  identifier(name: string): ExprIR
  /** Register a file-local factory whose identifier bindings substitute an expression without emitting a declaration. */
  aliasFactory(name: string, alias: ExprIR, destructureDiagnostic?: string): void
  /** Report a limitation to the author exactly as written. */
  report(message: string): void
  /**
   * Module items this file IMPORTS from the sibling file that declares them (an owner's `shared` items, marked
   * `external`, see `module-index.ts`): a scanner registers for them what it registers for its own file's items (an
   * alias factory), so they read here exactly as they do where they are declared.
   */
  readonly importedItems: readonly ExtModuleItem[]
  /**
   * Every value this file imports from an app module, resolved through re-exports and barrels to the module that
   * declares it (`.ts` or `.tsx`), with what THAT module's own scan recorded. A plugin whose facts are per-file metadata
   * (an `@pyreon/http` client or endpoint, which declares nothing natively) reads them here, so an imported binding
   * lowers exactly as a same-file one (#5162). Empty without the build's module index (a lone `transform`).
   */
  readonly importedBindings: readonly ImportedBinding[]
}

/**
 * A request's `response` schema. Without `home` the schema is a binding of the file being compiled; with it, a binding of
 * another module (the endpoint, or the schema itself, was imported), which the compiler reads through the build's index.
 */
export interface ResponseSchemaRef {
  readonly binding: string
  readonly array: boolean
  readonly home?: { readonly path: string; readonly name: string } | undefined
}

/** One imported value, resolved to its declaring module (see {@link ModuleScan.importedBindings}). */
export interface ImportedBinding {
  /** The name it has in this file (`import { a as local }`). */
  readonly local: string
  /** The name it is declared under in {@link path}. */
  readonly name: string
  /** The declaring module, absolute. */
  readonly path: string
  /** What the declaring module's scan stored under `key` (`fileState`), or `undefined` when it stored nothing. */
  state<T>(key: string): T | undefined
}

/**
 * Each parse's scan state (`fileState`), by its result: what `ImportedBinding.state` reads from a sibling's parse. Weak, so
 * it lives exactly as long as the parse result the build's module index caches, and no longer.
 */
const scanStates = new WeakMap<object, ReadonlyMap<string, unknown>>()

/** Record `state` as the scan state of the parse that produced `result`. */
export function recordScanState(result: object, state: ReadonlyMap<string, unknown>): void {
  scanStates.set(result, state)
}

/** The scan state of the parse that produced `result`. */
export function scanStateOf(result: object): ReadonlyMap<string, unknown> | undefined {
  return scanStates.get(result)
}

/** A per-file pre-pass; runs once per compile, in plugin order. */
export type ModuleScanner = (scan: ModuleScan) => void

/** What an element rewrite may ask of the parser. */
export interface JsxRewriteContext {
  /** Plugin-owned memory for THIS file (shared with `scanModule`); namespace the key with the plugin name. */
  fileState<T>(key: string, init: () => T): T
  /**
   * Ask for declarations on the component being parsed: `head` ahead of its own declarations, `tail` after them.
   * Requested once per `key` however many elements ask, and applied when the component is finished (a request made
   * while parsing something that turns out not to be a component is applied to the next one, as it always was).
   */
  requestComponentDecls(
    key: string,
    decls: { readonly head?: readonly DeclIR[]; readonly tail?: readonly DeclIR[] },
  ): void
  /**
   * Warn about the element. The compiler puts the file, the line and the column in front. What `<Web>` holds is not in the
   * native app, so nothing is said about it. Do not name a platform: `check` shows a message that both have once.
   */
  report(message: string): void
  /**
   * The value of an attribute that the emitters read while they write the code: a literal, or the name of a constant of this
   * file that is one. `undefined`: they see no value, and leave the attribute out.
   */
  writtenValue(value: ExprIR): string | number | boolean | undefined
}

/**
 * Rewrite a JSX element the parser just built — for a tag that names a LOCAL binding the plugin recorded when it scanned the
 * file (`const Box = kinetic('div').preset('fade')`), which no import guard can claim. `el.tag` is the name that `scanModule`
 * saw: `UserScope` also for `import { UserScope as Shell } from '@pyreon/core'`. `bindingOf(el)` has the author's. Returns the
 * element that replaces it (a fragment: its children alone, in the same place), or `undefined` to leave it. Called for every
 * element once a plugin registers one, so the first check must be cheap.
 */
export type JsxElementRewrite = (
  el: JsxElementIR,
  ctx: JsxRewriteContext,
) => JsxElementIR | JsxFragmentIR | undefined

/** A call of a plugin-known binding, lowered to a concrete request. */
export interface ResolvedRequest {
  /** The URL as a compile-time constant (with `:name` placeholders when `urlExpr` is set). */
  readonly url: string
  /** Set when a path parameter is a RUNTIME value: a `template` the emit renders as native string interpolation. */
  readonly urlExpr?: ExprIR | undefined
  readonly method: string
  readonly headers?: Record<string, string> | undefined
  /**
   * Header values that are RUNTIME expressions (a token, a signal read), evaluated when the request is built — the
   * moment the web evaluates the call's `headers`. A name here never also appears in `headers`.
   */
  readonly headerExprs?: Record<string, ExprIR> | undefined
  readonly body?: string | undefined
  /**
   * A body that is only known at RUNTIME, as an expression of type `string` (a `json` value serialized through the
   * web-identical `JSON.stringify` lowering). Mutually exclusive with `body`.
   */
  readonly bodyExpr?: ExprIR | undefined
  /**
   * A body the request STREAMS (a `multipart` form, or a raw `body` that may be a `fileFromUri` file), as a marker
   * call the request writers lower (`swiftHttpRequestArgs` / `kotlinHttpRequestArgs`). Exclusive with the others.
   */
  readonly upload?: ExprIR | undefined
  /**
   * The schema binding the request's `response` names (evidence for the decode type's `Int`/`Double` fields): a binding
   * of this file, or, with `home`, the module that DECLARES the schema (absolute path) and its name there.
   */
  readonly response?: ResponseSchemaRef | undefined
  /**
   * The client's lowered `use: [...]` middleware, as an expression the request's EMITTER passes to the native
   * `PyreonHttp.send(…, middleware:)`. Only set for a caller that declared {@link RequestOptions.middleware}; a client with
   * middleware resolved for any other caller is reported and stays web, so no consumer can drop it in silence.
   */
  readonly middleware?: ExprIR | undefined
  /**
   * The source resolves an answer that carries no JSON — a bodyless status (204 / 205 / 304) or an empty body — as
   * `undefined` instead of parsing it (`@pyreon/http`'s `.json()`); the runtime test is `PyreonHttpResponse.isNoContent`.
   * A caller that decodes settles such an answer as "no data" (a fetch resolves empty, a mutation succeeds with nothing)
   * — or, for a query, fails it the way TanStack fails undefined data (see {@link queryHash}).
   */
  readonly emptyAsUndefined?: boolean | undefined
  /**
   * The web query key's TanStack hash (`JSON.stringify` of the key with object keys sorted) as a string expression —
   * what the web's `<queryHash> data is undefined` error names. Set by a source whose `.query()` builds the key, when
   * the key can be spelled natively.
   */
  readonly queryHash?: ExprIR | undefined
  /**
   * The request deadline in milliseconds, decided as the web decides it (call → declaration → client → the client's
   * default). Absent means no deadline (`timeout: false`, or a source that has none).
   */
  readonly timeoutMs?: number | undefined
}

/** What the CALLER can honour. */
export interface RequestOptions {
  /** The caller re-runs when a path parameter changes (a keyed query), so a runtime value is honourable. */
  readonly allowRuntimeParams: boolean
  /** The caller consumes the RAW body as a stream. */
  readonly streaming: boolean
  /**
   * The caller emits {@link ResolvedRequest.middleware}. Opt-in on purpose: a request source that has middleware to
   * apply REFUSES a caller that did not declare it (warning by name), rather than handing it a field it would ignore.
   */
  readonly middleware?: boolean | undefined
  /**
   * The caller EMITS `bodyExpr` and `headerExprs` — a runtime `json` body or header value. Opt-in, because a source
   * that resolved them for a caller that ignores them would drop them in silence; without it they are reported and
   * omitted, as before.
   */
  readonly runtimeValues?: boolean | undefined
  /**
   * The caller reads only the request's IDENTITY (its method and URL, e.g. the cache key a mutation invalidates) and
   * sends nothing. A source must then not refuse for anything that only matters to a send: client middleware is neither
   * applied nor a reason to stay web, and {@link ResolvedRequest.middleware} is left unset.
   */
  readonly identityOnly?: boolean | undefined
}

/** A request's identity as its declaration states it: what a caller that sends nothing (an invalidation) reads. */
export interface RequestIdentity {
  /** The HTTP method, upper case. */
  readonly method: string
  /** The path parameter names, in template order. */
  readonly pathParams: readonly string[]
}

export interface RequestSource {
  /** True when `name` is a binding this source resolves. */
  has(name: string, ctx: ParseContext): boolean
  /**
   * The declared method and path parameters of `name`, from the source's own facts — so a reader needs no access to the
   * declaration's AST, which may sit in another file (an imported endpoint). `null` when `name` is not this source's.
   */
  identity?(name: string, ctx: ParseContext): RequestIdentity | null
  /** The request for a call of `name` with `arg` as its first argument, or `null` after reporting why it stays web. */
  resolve(
    name: string,
    arg: AstNode | undefined,
    options: RequestOptions,
    ctx: ParseContext,
  ): ResolvedRequest | null
}

type ScanPlugin = {
  readonly name: string
  readonly modules?: readonly string[] | undefined
  readonly constants?: ((name: string) => string | undefined) | undefined
  readonly scanModule?: ModuleScanner | undefined
  readonly rewriteElement?: JsxElementRewrite | undefined
  readonly requestSources?: readonly RequestSource[] | undefined
  readonly destructureCalls?: readonly string[] | undefined
  readonly componentOnlyCalls?: readonly string[] | undefined
}

export interface ScanRegistry {
  readonly constants: ReadonlyMap<string, (name: string) => string | undefined>
  readonly scanners: readonly { readonly owner: string; readonly scan: ModuleScanner }[]
  /** Element rewrites in plugin order. */
  readonly elementRewriters: readonly {
    readonly owner: string
    readonly rewrite: JsxElementRewrite
  }[]
  readonly sources: readonly { readonly owner: string; readonly source: RequestSource }[]
  /** Hooks whose result may be destructured (`const { data } = useQuery(…)`). */
  readonly destructureCalls: ReadonlySet<string>
  /** Calls that lower only inside a component body (a file-scope declaration of one is reported as misplaced). */
  readonly componentOnlyCalls: ReadonlySet<string>
}

/** Build the registry from every plugin's scan-side hooks, in plugin order. */
export function createScanRegistry(plugins: readonly ScanPlugin[]): ScanRegistry {
  const constants = new Map<string, (name: string) => string | undefined>()
  const scanners: { owner: string; scan: ModuleScanner }[] = []
  const elementRewriters: { owner: string; rewrite: JsxElementRewrite }[] = []
  const sources: { owner: string; source: RequestSource }[] = []
  const destructureCalls = new Set<string>()
  const componentOnlyCalls = new Set<string>()
  for (const plugin of plugins) {
    if (plugin.constants !== undefined)
      for (const module of plugin.modules ?? []) {
        if (constants.has(module))
          throw new Error(`[Pyreon] imported constants for "${module}" have more than one owner.`)
        const resolve = plugin.constants
        constants.set(module, (name) => {
          const value = resolve(name)
          if (value !== undefined && typeof value !== 'string')
            throw new Error(`[Pyreon] Plugin "${plugin.name}" constant "${name}" must resolve to a string or undefined.`)

          return value
        })
      }
    if (plugin.scanModule !== undefined)
      scanners.push({ owner: plugin.name, scan: plugin.scanModule })
    if (plugin.rewriteElement !== undefined)
      elementRewriters.push({ owner: plugin.name, rewrite: plugin.rewriteElement })
    for (const source of plugin.requestSources ?? []) sources.push({ owner: plugin.name, source })
    for (const name of plugin.destructureCalls ?? []) destructureCalls.add(name)
    for (const name of plugin.componentOnlyCalls ?? []) componentOnlyCalls.add(name)
  }

  return Object.freeze({
    constants,
    scanners: Object.freeze(scanners),
    elementRewriters: Object.freeze(elementRewriters),
    sources: Object.freeze(sources),
    destructureCalls,
    componentOnlyCalls,
  })
}
