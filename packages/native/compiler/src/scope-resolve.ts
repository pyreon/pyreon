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
import type { ComponentIR, DeclIR, ExprIR, StatementIR } from './types'

/** What a name resolves to: the module-level callable, or a binding that shadows it (and whether that one is callable). */
export type ScopeBinding = { readonly kind: 'module' } | { readonly kind: 'local'; readonly callable: boolean }

/** A component's resolved references. */
export interface ComponentScopes {
  /** The binding `name` resolves to at `ref` (the identifier node), or in the component's own scope when `ref` was not walked. */
  resolve(name: string, ref?: object): ScopeBinding
  /** How many arguments the call `ref` is the callee of passes; `undefined` when `ref` is not called. */
  arity(ref: object): number | undefined
}

const MODULE: ScopeBinding = { kind: 'module' }
const LOCAL_CALLABLE: ScopeBinding = { kind: 'local', callable: true }
const LOCAL_VALUE: ScopeBinding = { kind: 'local', callable: false }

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
  const refs = new WeakMap<object, ScopeBinding>()
  const arities = new WeakMap<object, number>()
  const component = componentFrame(c, isCallableDecl)
  if (moduleCallables.size > 0) {
    const walker = new ScopeWalker(moduleCallables, refs, arities)
    const chain = [component]
    for (const d of c.decls) walker.decl(d, chain)
    walker.expr(c.returnExpr, chain)
  }

  return {
    resolve(name, ref) {
      const hit = ref === undefined ? undefined : refs.get(ref)
      if (hit !== undefined) return hit

      return component.get(name) ?? MODULE
    },
    arity: (ref) => arities.get(ref),
  }
}

/** The component body's own bindings: its declarations, and its props when the parameter is destructured. */
function componentFrame(c: ComponentIR, isCallableDecl: (d: DeclIR) => boolean): Frame {
  const frame = new Map<string, ScopeBinding>()
  // `function Row({ fmt })` binds `fmt`; `function Row(props)` binds only `props` (a `props.fmt` read binds nothing).
  if (c.propsParamName === undefined) {
    for (const p of c.props) frame.set(p.name, callableIf(p.type.kind === 'function'))
  }
  for (const d of c.decls) {
    const name = (d as { name?: unknown }).name
    if (typeof name === 'string') frame.set(name, callableIf(d.kind === 'function' || isCallableDecl(d)))
  }

  return frame
}

class ScopeWalker {
  constructor(
    private readonly moduleCallables: ReadonlySet<string>,
    private readonly refs: WeakMap<object, ScopeBinding>,
    private readonly arities: WeakMap<object, number>,
  ) {}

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
    switch (e.kind) {
      case 'identifier':
        if (this.moduleCallables.has(e.name)) this.refs.set(e, lookup(e.name, chain))
        return
      case 'call':
        if (e.callee.kind === 'identifier') this.arities.set(e.callee, e.args.length)
        this.any(e, chain)
        return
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
  private any(node: object, chain: readonly Frame[]): void {
    for (const [key, value] of Object.entries(node)) {
      if (NON_EXPR_KEYS.has(key) || value === null || typeof value !== 'object') continue
      if (!Array.isArray(value)) {
        if (isNode(value)) this.expr(value as ExprIR, chain)
        continue
      }
      if (value.some((v) => isNode(v) && STATEMENT_KINDS.has(v.kind))) {
        this.block(value as StatementIR[], chain)
        continue
      }
      for (const v of value) {
        if (isNode(v)) this.expr(v as ExprIR, chain)
        else if (Array.isArray(v)) this.any(v, chain)
      }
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
