// A call that the platform answers later gives a promise on the web, also where no `await` stands before it:
//
//   const take = async () => camera.capture()
//   const photo = camera.capture(); status.set('waiting'); show(await photo)
//
// Natively such a call is `async` (Swift) or `suspend` (Kotlin), so it can only stand in a task. This pass writes the
// promise of that task in its place, `(async () => await camera.capture())()`, and no later step has to ask again.

import { packageFunction } from './emit-promise'
import { type FunctionLists, asyncBlock, NO_VALUE } from './promise-lowering'
import { bindServices } from './registry-lookup'
import { unparenExpr } from './render-slots'
import type { ServiceDescriptor } from './services'
import type { ExprIR, AttrIR, StatementIR, TypeIR } from './types'

type Call = Extract<ExprIR, { kind: 'call' }>
type Arrow = Extract<ExprIR, { kind: 'arrow' }>
type Services = ReadonlyMap<string, ServiceDescriptor>

/** What stands around a statement: a plain function, an async one, or a `try` in an async one. */
type Around = 'plain' | 'async' | 'try'

/** The fields of a node that hold types or a plugin's own data: what is called in there is the plugin's. */
const OPAQUE = new Set(['payload', 'paramTypes', 'returnAnnot', 'returnType', 'declaredType', 'type'])

/** The type of what `e` gives, where it is such a call: `{}` where that is not known. */
function answeredLater(e: ExprIR, services: Services): { value?: TypeIR | undefined } | undefined {
  if (e.kind !== 'call') return undefined
  if (e.callee.kind === 'identifier') {
    const lowering = packageFunction(e.callee)?.lowering

    return lowering?.answersLater === true ? { value: lowering.returns } : undefined
  }
  if (e.callee.kind !== 'member' || e.callee.object.kind !== 'identifier') return undefined
  const service = services.get(e.callee.object.name)
  // Of an app's own native module nothing says which methods answer later, so only an `await` does.
  if (service?.asyncMethods === undefined || service.asyncMethods === 'all' || !service.asyncMethods.includes(e.callee.property)) return undefined

  return { value: service.methodReturns?.[e.callee.property] }
}

const wait = (expr: ExprIR): ExprIR => ({ kind: 'await', expr })

class LaterCalls {
  /** The services that no nearer name hides. */
  constructor(private readonly services: Services) {}

  /** `names` stand for something else in here. */
  private without(names: readonly string[]): LaterCalls {
    return names.some((name) => this.services.has(name)) ? new LaterCalls(new Map([...this.services].filter(([name]) => !names.includes(name)))) : this
  }

  /** A function with its own names. */
  body(params: readonly string[], stmts: StatementIR[], around: Around): void {
    this.without(params).held(stmts, around)
  }

  private statement(st: StatementIR, around: Around): void {
    if (st.kind === 'expr' && this.isLater(st.expr)) {
      this.inside(unparenExpr(st.expr))
      st.expr = asyncBlock([{ kind: 'expr', expr: wait(st.expr) }], NO_VALUE)
    } else if (st.kind === 'return' && around === 'async' && st.expr !== undefined && this.isLater(st.expr)) {
      this.inside(unparenExpr(st.expr))
      st.expr = wait(st.expr)
    } else this.inside(st, around)
  }

  /** What stands in the place of `e`. */
  private expr(e: ExprIR): ExprIR {
    this.inside(e)
    const later = answeredLater(e, this.services)

    return later === undefined ? e : asyncBlock([{ kind: 'return', expr: wait(e) }], later.value)
  }

  /** The operand of an `await`, which waits for the call itself. A call it chooses (`await (ready ? f() : g())`) is a promise. */
  private awaited(e: ExprIR): ExprIR {
    if (e.kind === 'paren') return { ...e, inner: this.awaited(e.inner) }
    this.inside(e)

    return e
  }

  private isLater(e: ExprIR): boolean {
    return answeredLater(unparenExpr(e), this.services) !== undefined
  }

  private arrow(e: Arrow): void {
    if (e.stmts !== undefined) return this.body(e.params, e.stmts, e.async === true ? 'async' : 'plain')
    const own = this.without(e.params)
    if (e.async !== true || !own.isLater(e.body)) e.body = own.expr(e.body)
    else {
      own.inside(unparenExpr(e.body))
      e.body = wait(e.body)
    }
  }

  /** A handler of an element, which nobody reads the result of. */
  private handler(attr: Extract<AttrIR, { kind: 'event' }>): void {
    const fn = attr.handler
    if (fn.kind === 'arrow' && fn.async !== true && fn.stmts === undefined && this.without(fn.params).isLater(fn.body)) {
      fn.stmts = [{ kind: 'expr', expr: fn.body }]
      fn.body = { kind: 'literal', value: '' }
    }
    this.inside(fn)
  }

  /** Everything in `node`, which stays itself. */
  inside(node: object, around: Around = 'plain'): void {
    const n = node as (ExprIR | StatementIR | AttrIR) & { item?: unknown; catchParam?: unknown }
    if (n.kind === 'await') return void (n.expr = this.awaited(n.expr))
    if (n.kind === 'arrow') return this.arrow(n)
    if (n.kind === 'event') return this.handler(n)
    // `n` of `for (const n of …)` and the error of a `catch` are names of this statement alone.
    const own = this.without([n.item, n.catchParam].filter((name) => typeof name === 'string'))
    for (const [key, value] of Object.entries(n)) if (!OPAQUE.has(key)) (n as unknown as Record<string, unknown>)[key] = own.held(value, n.kind === 'try' && around === 'async' && leavesTry(n, key) ? 'try' : around)
  }

  /** `value`, a field of a node. */
  private held(value: unknown, around: Around): unknown {
    if (value === null || typeof value !== 'object') return value
    if (Array.isArray(value)) {
      const block = this.without(declaredIn(value))
      value.forEach((item, i) => (value[i] = block.held(item, around)))

      return value
    }
    const { kind } = value as { kind?: unknown }
    if (kind === 'call') return this.expr(value as Call)
    if (typeof kind === 'string' && STATEMENTS.has(kind)) this.statement(value as StatementIR, around)
    else this.inside(value, around)

    return value
  }
}

/** Whether a `return` in the part `key` of `st` leaves a `try` whose `catch` or `finally` comes after it. */
const leavesTry = (st: Extract<StatementIR, { kind: 'try' }>, key: string): boolean => key === 'body' || (key === 'catchBody' && st.finallyBody !== undefined)

/** The statements that are no expression with the same `kind`. */
const STATEMENTS = new Set<string>(['expr', 'return'] satisfies StatementIR['kind'][])

/** The names that the statements of a block declare for it. */
const declaredIn = (block: readonly unknown[]): string[] =>
  (block as readonly (StatementIR | null)[]).flatMap((st) => (st?.kind === 'let' || st?.kind === 'declare' ? [st.name] : []))

/** Write the promise of every call that is answered later and that nothing waits for. In place, before {@link lowerAsyncFunctions}. */
export function promiseLaterCalls(file: FunctionLists): void {
  const inFile = new LaterCalls(new Map())
  for (const d of [...file.helperFns, ...file.members]) if (d.kind === 'function') inFile.body(d.params.map((p) => p.name), d.body, d.async === true ? 'async' : 'plain')
  for (const c of file.components) {
    const inComponent = new LaterCalls(bindServices(c.decls))
    for (const d of c.decls) {
      if (d.kind === 'function') inComponent.body(d.params.map((p) => p.name), d.body, d.async === true ? 'async' : 'plain')
      else inComponent.inside(d)
    }
    if (c.returnExpr !== null && typeof c.returnExpr === 'object') inComponent.inside(c.returnExpr)
  }
}
