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
 * arrow and handler; each block; loop variables; `catch` parameters), and records the binding of every reference, keyed
 * by the identifier node. The emitters use an expression again (value-const inlining, substitutions) with the same
 * identifiers, and a copy (`cloneIr`, `{ ...node }`) keeps the place of its original, so a reference is found wherever it
 * is emitted. One the walk never saw (a node built during emit) resolves in the component's own scope.
 *
 * Names an inlined hook introduces are ordinary component declarations by the time the IR exists (hook inlining is a
 * source pass), and destructured props are either a destructured parameter (the props are then bindings of the
 * component) or rewritten to `props.x` reads before parsing (props-destructure.ts), so neither needs a case here.
 */
import { typeIsFunctionOrOptionalFunction } from './infer-type'
import { unparenExpr } from './render-slots'
import type { ComponentIR, DeclIR, ExprIR, ExtModuleItem, IdentifierIR, StatementIR } from './types'

/** What a name resolves to: what the module declares, or a binding that shadows it (and whether that one is callable). */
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
  find(ref: IdentifierIR): ScopeBinding | undefined
  /** What `name` is bound to where `ref` stands, when the walk reached it (`props.id`: what `id` is there). */
  at(name: string, ref: IdentifierIR): ScopeBinding | undefined
  /** The binding `name` resolves to at `ref` (the identifier node), or in the component's own scope when `ref` was not walked. */
  resolve(name: string, ref?: IdentifierIR): ScopeBinding
  /** How many arguments the call `ref` is the callee of passes; `undefined` when `ref` is not called. */
  arity(ref: IdentifierIR): number | undefined
  /** Whether the walked code reads or binds `name` anywhere: a name the compiler makes up must be another one. */
  uses(name: string): boolean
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

/** Whether the value of a declaration is a function, as an emitter knows it from the types. */
interface Held {
  isFunction: boolean
}

/** Where a declaration keeps its `Held`. The key is a symbol, so `{ ...node }` and `cloneIr` give a rewritten or copied one the same. */
const HELD = Symbol('held')

type Declaration = (StatementIR | DeclIR) & { [HELD]?: Held }

/** The binding of a declaration that holds a value: a function when it is written as one, or when `markFunction` says so. */
function valueBinding(declaration: Declaration, isOwn: boolean, isWrittenAsFunction: boolean): ScopeBinding {
  const held = (declaration[HELD] ??= { isFunction: false })

  return {
    kind: 'local',
    get callable() {
      return isWrittenAsFunction || held.isFunction
    },
    ...(isOwn ? { own: true as const } : {}),
  }
}

/** Say that the value of `declaration` is a function: `const save = props.save`. */
export function markFunction(declaration: Declaration): void {
  if (declaration[HELD] !== undefined) declaration[HELD].isFunction = true
}

/** Resolve every reference in `c`; `isCallableDecl` says whether a plugin declaration binds something callable (`useNavigate()`). */
export function resolveComponentScopes(c: ComponentIR, isCallableDecl: (d: DeclIR) => boolean): ComponentScopes {
  return resolvedIn(componentFrame(c, isCallableDecl), (walker, chain) => {
    for (const d of c.decls) walker.decl(d, chain)
    walker.expr(c.returnExpr, chain)
  })
}

/** What `name` is bound to where `ref` stands. `isLocal` answers for a node that the walk never saw: the emit made it. */
export function bindingAt(
  scopes: ComponentScopes | undefined,
  name: string,
  ref: IdentifierIR | undefined,
  isLocal: (name: string) => boolean,
): ScopeBinding {
  const written = ref && scopes?.at(name, ref)
  if (written === undefined && isLocal(name)) return LOCAL_VALUE

  return written ?? scopes?.resolve(name) ?? MODULE
}

/** Who declares a name: the module, the component (or the store) itself, or a scope nested in it. */
export type Owner = 'module' | 'own' | 'nested'

/**
 * Whose name `name` is where `ref` stands: the module's, the component's `own` (a declaration, a destructured prop), or
 * one of a `nested` scope.
 */
export function ownerOfName(...asked: Parameters<typeof bindingAt>): Owner {
  const binding = bindingAt(...asked)
  if (binding.kind === 'module') return 'module'

  return binding.own === true ? 'own' : 'nested'
}

/** Of the owners of several names, the one whose scope is the innermost. */
export const nearestOwner = (owners: readonly Owner[]): Owner => (['nested', 'own'] as const).find((one) => owners.includes(one)) ?? 'module'

/** The component's own names that its functions and computeds write (`size = 1`, `size++`). */
export function writtenOwnNames(decls: readonly DeclIR[], scopes: ComponentScopes): Set<string> {
  const written = new Set<string>()
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return
    const { kind, argument, target } = node as { kind?: unknown; argument?: unknown; target?: unknown }
    const to = (kind === 'update' ? argument : kind === 'assign' ? target : undefined) as ExprIR | undefined
    if (to?.kind === 'identifier' && scopes.resolve(to.name, to).own === true) written.add(to.name)
    for (const value of Object.values(node)) visit(value)
  }
  for (const d of decls) if (d.kind === 'function' || d.kind === 'computed') visit(d)

  return written
}

/** The code a module holds outside its components. */
export interface ModuleCode {
  /** Its helpers and its state. */
  readonly decls: readonly DeclIR[]
  /** The initial values of its constants. */
  readonly values: readonly ExprIR[]
  /** What plugins declare: a store, a model. */
  readonly items: readonly ExtModuleItem[]
  /** Whether the code of an item reads its members by their bare names, which then hide the module's. */
  readonly hasBareMembers: (item: ExtModuleItem) => boolean
}

/** Resolve every reference outside the components (`resolveComponentScopes` does theirs). */
export function resolveModuleScopes(module: ModuleCode): ComponentScopes {
  const items = module.items.map((item) => ({ payload: item.payload, own: module.hasBareMembers(item) ? [memberFrame(item.payload)] : [] }))

  return resolvedIn(new Map(), (walker, chain) => {
    for (const d of module.decls) walker.decl(d, chain)
    for (const v of module.values) walker.expr(v, chain)
    for (const { payload, own } of items) walker.any(payload, [...chain, ...own])
  })
}

/** The named members of what a plugin declares: the signals and the functions of a store. */
function memberFrame(payload: ExtModuleItem['payload']): Frame {
  const members = Object.values(payload).flatMap((v) => (Array.isArray(v) ? (v as readonly unknown[]) : []))
  const named = members.filter((m): m is { name: string; kind?: unknown } => typeof (m as { name?: unknown } | null)?.name === 'string')

  return new Map(named.map((m) => [m.name, ownCallableIf(m.kind === 'function')]))
}

/** Where a reference stands, and how many arguments the call it is the callee of passes. */
interface Place {
  readonly chain: readonly Frame[]
  readonly arity: number | undefined
}

/** Where a reference that a walk has reached keeps its place, for the copies that the emitters make after the walk (`HELD`). */
const PLACE = Symbol('place')

type Placed = IdentifierIR & { [PLACE]?: Place }

/** Whether the app wrote `ref`: a walk has reached it. One that the emit or a plugin makes up has no place. */
export const isWritten = (ref: IdentifierIR): boolean => (ref as Placed)[PLACE] !== undefined

/** Walk code in the scope `outer`, and keep what each reference is bound to. */
function resolvedIn(outer: Frame, walk: (walker: ScopeWalker, chain: readonly Frame[]) => void): ComponentScopes {
  const reached = new WeakMap<IdentifierIR, Place>()
  const arities = new WeakMap<object, number>()
  const read = new Set<string>()
  const scopes = new Set<readonly Frame[]>()
  const walker = new ScopeWalker((e, chain) => {
    if (e.kind === 'identifier') {
      const place: Place = { chain, arity: arities.get(e) }
      reached.set(e, place)
      ;(e as Placed)[PLACE] = place
      read.add(e.name)
      scopes.add(chain)
    }
    if (e.kind === 'call' && e.callee.kind === 'identifier') arities.set(e.callee, e.args.length)

    return false
  })
  walk(walker, [outer])

  // The walk's own places come first: a constant's value is a part of each component that reads it.
  const placeOf = (ref: Placed): Place | undefined => reached.get(ref) ?? ref[PLACE]
  const at: ComponentScopes['at'] = (name, ref) => {
    const place = placeOf(ref)

    return place && lookup(name, place.chain)
  }

  return {
    find: (ref) => at(ref.name, ref),
    at,
    resolve: (name, ref) => (ref && at(name, ref)) ?? outer.get(name) ?? MODULE,
    arity: (ref) => placeOf(ref)?.arity,
    uses: (name) => read.has(name) || outer.has(name) || [...scopes].some((chain) => chain.some((frame) => frame.has(name))),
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
    if (typeof name === 'string') frame.set(name, d.kind === 'function' ? OWN_FUNCTION : valueBinding(d, true, isCallableDecl(d)))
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

/** What each name is bound to at the top of `c`, outside every function of it. */
export function topScope(c: ComponentIR): (name: string) => ScopeBinding {
  const chain = [componentFrame(c, () => false)]

  return (name) => lookup(name, chain)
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
        const inner = [...chain, new Map(d.params.map((p) => [p.name, callableIf(p.type.kind === 'function')]))]
        // A default value sees the parameters: in `(a, b = a)` it is the first one.
        for (const p of d.params) if (p.defaultValue !== undefined) this.expr(p.defaultValue, inner)
        this.block(d.body, inner)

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
        frame.set(s.name, valueBinding(s, false, unparenExpr(s.expr).kind === 'arrow' || typeIsFunctionOrOptionalFunction(s.declaredType)))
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

/** The innermost binding of `name` along `chain`, else what the module declares. */
function lookup(name: string, chain: readonly Frame[]): ScopeBinding {
  for (let i = chain.length - 1; i >= 0; i--) {
    const hit = chain[i]!.get(name)
    if (hit !== undefined) return hit
  }

  return MODULE
}
