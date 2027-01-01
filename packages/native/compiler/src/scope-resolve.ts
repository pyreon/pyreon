/**
 * Lexical scope for the native emitters: what a name means where it is written.
 *
 * A module-level callable (a helper function, a view helper, a closure const — this file's or one imported from a
 * sibling) is CALLED natively (`stamp()`), while a signal or computed read is a bare property (`label()` → `label`).
 * Both arrive as `call(identifier, [])`, so the emitters must know which binding the identifier names at THAT spot.
 * The answer is TypeScript's: the innermost enclosing binding. A flat per-component name set gets it wrong both ways —
 * a handler's own `const stamp = 3` is invisible to the JSX beside it, and a prop read as `props.fmt` creates no
 * binding at all (only destructuring does).
 *
 * `resolveComponentScopes` walks a component's IR once, keeping a chain of scopes (the component body; each function,
 * arrow and handler; each block; loop variables; `catch` parameters), and records the binding of every reference to a
 * module callable's name, keyed by the identifier node. The emitters copy IR around (value-const inlining,
 * substitutions) but never a leaf identifier, so the node is found again wherever its expression is re-emitted. A
 * reference the walk never saw (a node built during emit) resolves in the component's own scope.
 *
 * Names an inlined hook introduces are ordinary component declarations by the time the IR exists (hook inlining is a
 * source pass), and destructured props are either a destructured parameter (the props are then bindings of the
 * component) or rewritten to `props.x` reads before parsing (props-destructure.ts), so neither needs a case here.
 */
import { typeIsFunctionOrOptionalFunction } from './infer-type'
import { unparenExpr } from './render-slots'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, StatementIR } from './types'

/** What a name resolves to: the module-level callable, or a binding that shadows it (and whether that one is callable). */
export type ScopeBinding =
  | { readonly kind: 'module'; readonly own?: undefined }
  /**
   * `declared`: a function the component DECLARES (a `fun`, whose value Kotlin writes `::name`; any other callable is a
   * value already). `own`: a declaration or prop of the component or the store itself, not a binding of a nested scope.
   */
  | { readonly kind: 'local'; readonly callable: boolean; readonly declared?: true; readonly own?: true }

/** Resolved references: a component's, or the module's own bodies'. */
export interface ComponentScopes {
  /** The binding of `ref`, when the walk reached it. */
  find(ref: object): ScopeBinding | undefined
  /** The binding `name` resolves to at `ref` (the identifier node), or in the component's own scope when `ref` was not walked. */
  resolve(name: string, ref?: object): ScopeBinding
  /** How many arguments the call `ref` is the callee of passes; `undefined` when `ref` is not called. */
  arity(ref: object): number | undefined
}

const MODULE: ScopeBinding = { kind: 'module' }
const LOCAL_CALLABLE: ScopeBinding = { kind: 'local', callable: true }
const LOCAL_VALUE: ScopeBinding = { kind: 'local', callable: false }
const OWN_FUNCTION: ScopeBinding = { kind: 'local', callable: true, declared: true, own: true }
const OWN_CALLABLE: ScopeBinding = { kind: 'local', callable: true, own: true }
const OWN_VALUE: ScopeBinding = { kind: 'local', callable: false, own: true }

type Frame = ReadonlyMap<string, ScopeBinding>

/** Keys that hold a TYPE (or plugin JSON), never an expression: the walk does not descend into them. */
const NON_EXPR_KEYS: ReadonlySet<string> = new Set([
  'type',
  'paramTypes',
  'returnAnnot',
  'declaredType',
  'returnType',
  'keyType',
  'valueType',
  'elementType',
  'payload',
])

/** Statement kinds — an array holding one is a block, with its own scope. */
const STATEMENT_KINDS: ReadonlySet<string> = new Set([
  'let',
  'declare',
  'assign',
  'if',
  'return',
  'while',
  'for-of',
  'break',
  'continue',
  'for-range',
  'do-while',
  'switch',
  'throw',
  'try',
])

const ownCallableIf = (callable: boolean): ScopeBinding => (callable ? OWN_CALLABLE : OWN_VALUE)
const callableIf = (callable: boolean): ScopeBinding => (callable ? LOCAL_CALLABLE : LOCAL_VALUE)

/**
 * Resolve every reference to a module callable in `c`. `moduleCallables` is the set the module scope offers;
 * `isCallableDecl` says whether a plugin declaration binds something callable (`useNavigate()`).
 */
export function resolveComponentScopes(
  c: ComponentIR,
  moduleCallables: ReadonlySet<string>,
  isCallableDecl: (d: DeclIR) => boolean,
): ComponentScopes {
  const component = componentFrame(c, isCallableDecl)
  const own = c.decls.flatMap((d) => (d.kind === 'function' ? [d.name] : []))

  return resolvedIn(component, new Set([...moduleCallables, ...own]), (walker, chain) => {
    for (const d of c.decls) walker.decl(d, chain)
    walker.expr(c.returnExpr, chain)
  })
}

/** The code a module holds outside its components. */
export interface ModuleCode {
  /** Its helpers and its state. */
  readonly decls: readonly DeclIR[]
  /** The initial values of its constants. */
  readonly values: readonly ExprIR[]
  /** What plugins declare: a store, a model. Their named members hide a module callable of the same name. */
  readonly items: readonly ExtModuleItem[]
}

/** Resolve every reference to a module callable outside the components (`resolveComponentScopes` does theirs). */
export function resolveModuleScopes(module: ModuleCode, moduleCallables: ReadonlySet<string>): ComponentScopes {
  const items = module.items.map(({ payload }) => ({ payload, members: memberFrame(payload) }))
  const own = items.flatMap(({ members }) => [...members].flatMap(([name, binding]) => (binding === OWN_CALLABLE ? [name] : [])))

  return resolvedIn(new Map(), new Set([...moduleCallables, ...own]), (walker, chain) => {
    for (const d of module.decls) walker.decl(d, chain)
    for (const v of module.values) walker.expr(v, chain)
    for (const { payload, members } of items) walker.any(payload, [...chain, members])
  })
}

/** The named members of what a plugin declares: the signals and the functions of a store. */
function memberFrame(payload: ExtModuleItem['payload']): Frame {
  const members = Object.values(payload).flatMap((v) => (Array.isArray(v) ? (v as readonly unknown[]) : []))
  const named = members.filter((m): m is { name: string; kind?: unknown } => typeof (m as { name?: unknown } | null)?.name === 'string')

  return new Map(named.map((m) => [m.name, ownCallableIf(m.kind === 'function')]))
}

/** Walk code in the scope `outer`, and keep what each reference to one of `names` is bound to. */
function resolvedIn(outer: Frame, names: ReadonlySet<string>, walk: (walker: ScopeWalker, chain: readonly Frame[]) => void): ComponentScopes {
  const refs = new WeakMap<object, ScopeBinding>()
  const arities = new WeakMap<object, number>()
  if (names.size > 0) {
    const walker = new ScopeWalker((e, chain) => {
      if (e.kind === 'identifier' && names.has(e.name)) refs.set(e, lookup(e.name, chain))
      if (e.kind === 'call' && e.callee.kind === 'identifier') arities.set(e.callee, e.args.length)

      return false
    })
    walk(walker, [outer])
  }

  return {
    find: (ref) => refs.get(ref),
    resolve: (name, ref) => (ref === undefined ? undefined : refs.get(ref)) ?? outer.get(name) ?? MODULE,
    arity: (ref) => arities.get(ref),
  }
}

/** The component body's own bindings: its declarations, and its props when the parameter is destructured. */
function componentFrame(c: ComponentIR, isCallableDecl: (d: DeclIR) => boolean): Frame {
  const frame = new Map<string, ScopeBinding>()
  // `function Row({ fmt })` binds `fmt`; `function Row(props)` binds only `props` (a `props.fmt` read binds nothing).
  if (c.propsParamName === undefined) {
    for (const p of c.props) frame.set(p.name, ownCallableIf(p.type.kind === 'function'))
  }
  for (const d of c.decls) {
    const name = (d as { name?: unknown }).name
    if (typeof name === 'string') frame.set(name, d.kind === 'function' ? OWN_FUNCTION : ownCallableIf(isCallableDecl(d)))
  }

  return frame
}

/**
 * Visit every expression in `root`, outermost first. `isBound` says whether a name is bound where the expression
 * stands: by `params`, or by a callback, a block, a loop or a `catch` inside `root`. Return true to skip what is inside.
 */
export function walkScoped(
  root: ExprIR | readonly StatementIR[],
  params: readonly string[],
  visit: (e: ExprIR, isBound: (name: string) => boolean) => boolean,
): void {
  const walker = new ScopeWalker((e, chain) => visit(e, (name) => chain.some((frame) => frame.has(name))))
  const chain = [new Map(params.map((p) => [p, LOCAL_VALUE]))]
  if (isStatements(root)) walker.block(root, chain)
  else walker.expr(root, chain)
}

/** What each name is bound to where `place`, an expression of `c`, stands; `undefined` when `c` does not hold it. */
export function scopeAt(c: ComponentIR, place: ExprIR): ((name: string) => ScopeBinding) | undefined {
  let found: readonly Frame[] | undefined
  const walker = new ScopeWalker((e, chain) => {
    if (e === place) found = chain

    return found !== undefined
  })
  const chain = [componentFrame(c, () => false)]
  for (const d of c.decls) walker.decl(d, chain)
  walker.expr(c.returnExpr, chain)
  const around = found

  return around && ((name) => lookup(name, around))
}

const isStatements = (root: ExprIR | readonly StatementIR[]): root is readonly StatementIR[] => Array.isArray(root)

class ScopeWalker {
  /** `enter` is called for each expression before what is inside it, and returns true to skip that. */
  constructor(private readonly enter: (e: ExprIR, chain: readonly Frame[]) => boolean) {}

  decl(d: DeclIR, chain: readonly Frame[]): void {
    switch (d.kind) {
      case 'function': {
        for (const p of d.params) if (p.defaultValue !== undefined) this.expr(p.defaultValue, chain)
        const params = new Map(d.params.map((p) => [p.name, callableIf(p.type.kind === 'function')]))
        this.block(d.body, [...chain, params])

        return
      }
      case 'computed':
        if (d.expr !== undefined) this.expr(d.expr, chain)
        if (d.body !== undefined) this.block(d.body, chain)
        return
      case 'on-mount':
        this.block(d.body, chain)
        if (d.cleanup !== undefined) this.block(d.cleanup, chain)
        return
      default:
        // A plugin declaration's payload is JSON, not IR.
        if (d.kind !== 'ext') this.any(d, chain)
    }
  }

  expr(e: ExprIR, chain: readonly Frame[]): void {
    if (this.enter(e, chain)) return
    switch (e.kind) {
      case 'arrow': {
        const params = new Map(e.params.map((p, i) => [p, callableIf(e.paramTypes?.[i]?.kind === 'function')]))
        const inner = [...chain, params]
        if (e.stmts !== undefined) this.block(e.stmts, inner)
        this.expr(e.body, inner)

        return
      }
      case 'new-collection': {
        const { pairsFrom, ...rest } = e
        this.any(rest, chain)
        if (pairsFrom !== undefined) {
          this.expr(pairsFrom.source, chain)
          const inner = [...chain, new Map([[pairsFrom.param, LOCAL_VALUE]])]
          this.expr(pairsFrom.key, inner)
          this.expr(pairsFrom.value, inner)
        }

        return
      }
      default:
        this.any(e, chain)
    }
  }

  /** A statement list: one block scope holding every `let` / `declare` of the list (TDZ: from the block's start). */
  block(stmts: readonly StatementIR[], chain: readonly Frame[]): void {
    const frame = new Map<string, ScopeBinding>()
    for (const s of stmts) {
      // A function type may be optional (`let g: (() => string) | undefined`), as the emitters' `bindsFunction` reads it.
      if (s.kind === 'let') {
        frame.set(s.name, callableIf(unparenExpr(s.expr).kind === 'arrow' || typeIsFunctionOrOptionalFunction(s.declaredType)))
      } else if (s.kind === 'declare') frame.set(s.name, callableIf(typeIsFunctionOrOptionalFunction(s.declaredType)))
    }
    const inner = [...chain, frame]
    for (const s of stmts) this.statement(s, inner)
  }

  private statement(s: StatementIR, chain: readonly Frame[]): void {
    switch (s.kind) {
      case 'if':
        this.expr(s.cond, chain)
        this.block(s.then, chain)
        if (s.elseBody !== undefined) this.block(s.elseBody, chain)

        return
      case 'while':
      case 'do-while':
        this.expr(s.cond, chain)
        this.block(s.body, chain)
        return
      case 'for-of':
        this.expr(s.iterable, chain)
        this.block(s.body, [...chain, new Map([[s.item, LOCAL_VALUE]])])
        return
      case 'for-range': {
        this.expr(s.from, chain)
        this.expr(s.to, chain)
        if (s.step !== undefined) this.expr(s.step, chain)
        this.block(s.body, [...chain, new Map([[s.item, LOCAL_VALUE]])])

        return
      }
      case 'switch':
        this.expr(s.discriminant, chain)
        for (const c of s.cases) {
          for (const t of c.tests) this.expr(t, chain)
          this.block(c.body, chain)
        }

        return
      case 'try': {
        this.block(s.body, chain)
        if (s.catchBody !== undefined) {
          const param = new Map<string, ScopeBinding>(s.catchParam === undefined ? [] : [[s.catchParam, LOCAL_VALUE]])
          this.block(s.catchBody, [...chain, param])
        }
        if (s.finallyBody !== undefined) this.block(s.finallyBody, chain)

        return
      }
      default:
        this.any(s, chain)
    }
  }

  /** Every expression a node holds, in the same scope (attrs, children, arguments, fields, plugin slots, …). */
  any(node: object, chain: readonly Frame[]): void {
    for (const [key, value] of Object.entries(node)) {
      if (NON_EXPR_KEYS.has(key) || value === null || typeof value !== 'object') continue
      if (isNode(value) && value.kind === 'function') this.decl(value as DeclIR, chain)
      else if (isNode(value)) this.expr(value as ExprIR, chain)
      else if (Array.isArray(value) && value.some((v) => isNode(v) && STATEMENT_KINDS.has(v.kind))) this.block(value as StatementIR[], chain)
      // A list, or a part without a `kind` of its own: a field of an object literal, an attribute.
      else this.any(value, chain)
    }
  }
}

function isNode(v: unknown): v is { kind: string } {
  return typeof v === 'object' && v !== null && typeof (v as { kind?: unknown }).kind === 'string'
}

/** The innermost binding of `name` along `chain`, else the module callable. */
function lookup(name: string, chain: readonly Frame[]): ScopeBinding {
  for (let i = chain.length - 1; i >= 0; i--) {
    const hit = chain[i]!.get(name)
    if (hit !== undefined) return hit
  }

  return MODULE
}
