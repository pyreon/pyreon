// A reactive ACCESSOR written with a block body — `each={() => { const kept = …; return kept }}`, `when={() => { … }}`,
// `<Text>{() => { …; return `${n} items` }}</Text>` — reached the emitters as an arrow whose `body` is the parser's
// empty-literal sentinel (the statements live in `stmts`). Every accessor position unwraps a zero-parameter arrow to
// its `body`, so the value became `""` on BOTH targets with no warning (#4950): `ForEach("", id: \.id)`,
// `if !("").isEmpty` (a `<Show>` that never shows), a text that prints nothing.
//
// The class collapses at one rule: a block-bodied accessor IS a derived value, and PMTC already lowers a
// multi-statement `computed(() => { … })` on both targets (a Swift getter with statements, a Kotlin
// `derivedStateOf` with labelled returns). So a block accessor at the component's own JSX scope is lifted into a
// synthetic component `computed` and replaced by a read of it. The same holds for an immediately invoked block
// arrow (`{(() => { …; return x })()}`), whose Swift spelling broke a string interpolation and whose Kotlin body was
// dropped.
//
// Lifted only where the move cannot change meaning:
//   - at the component's JSX scope, never inside another arrow (a `<For>` row, a render prop): there the block may
//     read the callback's parameters, which a component-level computed cannot see;
//   - on a control-flow element (`For`, `Show`) or a canonical primitive, whose attributes are
//     values — a user component's prop may be a CALLBACK the component calls, which a value would break;
//   - when the block returns a value and no JSX (a view-returning block is a view builder, lowered by `planViewBlock`).
// Everything else keeps the arrow, and the emitters' accessor unwrap names it (`blockAccessorWarning`) instead of
// emitting the sentinel in silence.
import { madeIdentifier } from './binding'
import { isCanonicalPrimitive } from './canonical-primitives'
import { locatedAs } from './source-location'
import type { ChildIR, DeclIR, ExprIR, StatementIR, TypeIR } from './types'

type Arrow = Extract<ExprIR, { kind: 'arrow' }>

/** Elements whose attributes are values (or a `by` key callback, which has a parameter and is never lifted). */
const CONTROL_FLOW_TAGS = new Set(['For', 'Show', 'WebView'])

function hostsValues(tag: string): boolean {
  return CONTROL_FLOW_TAGS.has(tag) || isCanonicalPrimitive(tag)
}

/** Every `return` expression of a statement list, not descending into nested arrows (their returns are their own). */
function returnExprs(stmts: readonly StatementIR[]): (ExprIR | undefined)[] {
  const out: (ExprIR | undefined)[] = []
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    const rec = node as { kind?: unknown }
    if (rec.kind === 'arrow') return
    if (rec.kind === 'return') {
      out.push((node as { expr?: ExprIR }).expr)
      return
    }
    for (const v of Object.values(node)) visit(v)
  }
  visit(stmts)

  return out
}

function containsJsx(e: ExprIR | undefined): boolean {
  if (e === undefined) return false
  let found = false
  const visit = (node: unknown): void => {
    if (found || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const n of node) visit(n)
      return
    }
    const kind = (node as { kind?: unknown }).kind
    if (kind === 'jsx-element' || kind === 'jsx-fragment') {
      found = true
      return
    }
    if (kind === 'arrow') return
    for (const v of Object.values(node)) visit(v)
  }
  visit(e)

  return found
}

/**
 * The block of a zero-parameter, block-bodied arrow that returns a VALUE: every path's `return` carries an
 * expression and none is JSX. `undefined` for anything else (an expression-bodied arrow, a callback with
 * parameters, an action block with no value, a view builder).
 */
export function valueBlockOf(e: ExprIR): StatementIR[] | undefined {
  const x = e.kind === 'paren' ? e.inner : e
  if (x.kind !== 'arrow' || x.params.length > 0 || x.async === true) return undefined
  const stmts = (x as Arrow).stmts
  if (stmts === undefined || stmts.length === 0) return undefined
  const returns = returnExprs(stmts)
  if (returns.length === 0 || returns.some((r) => r === undefined || containsJsx(r))) return undefined
  // Every path must return a value: a path that falls off the end is `undefined` on the web, which a native getter
  // of the block's type cannot return (Swift "missing return", Kotlin `Any` where `Boolean` is expected).
  if (!alwaysReturns(stmts)) return undefined

  return stmts
}

/** Whether every path through `stmts` ends in a `return` (or a `throw`). */
export function alwaysReturns(stmts: readonly StatementIR[]): boolean {
  const last = stmts[stmts.length - 1]
  if (last === undefined) return false
  if (last.kind === 'return' || (last.kind as string) === 'throw') return true
  if (last.kind === 'if') return last.elseBody !== undefined && alwaysReturns(last.then) && alwaysReturns(last.elseBody)
  if (last.kind === 'switch') return last.cases.some((c) => c.tests.length === 0) && last.cases.every((c) => alwaysReturns(c.body))
  if (last.kind === 'try') return alwaysReturns(last.finallyBody ?? []) || (alwaysReturns(last.body) && (last.catchBody === undefined || alwaysReturns(last.catchBody)))

  return false
}

/**
 * THE read of a zero-parameter accessor arrow's value (`each={() => list()}` → `list()`), for every position that
 * takes a value from one, in the core and in every plugin (it is exported from `plugin-api`). An arrow with a block
 * body keeps its statements in `stmts` and an empty-literal `body` sentinel; one that reaches a reader here was not
 * lifted (`liftBlockAccessors`), so it is NAMED rather than read as `""` (#4950), and so is an `async` accessor,
 * whose value is a Promise. Anything that is not a zero-parameter arrow is returned as it is.
 *
 * `warn` is the core's warning array (the message is pushed once) or a plugin's reporter: pass the emit context's
 * `warnOnce`, since a host reads the same attribute more than once. No reader may take `.body` of a zero-parameter
 * arrow itself: `native-block-accessor-readers.test.ts` holds the compiler's and every plugin's sources to that.
 */
export function accessorBody(e: ExprIR, warn: string[] | ((message: string) => void)): ExprIR {
  if (e.kind !== 'arrow' || e.params.length > 0) return e
  const w =
    e.async === true
      ? asyncAccessorWarning()
      : e.stmts !== undefined && e.stmts.length > 0
        ? blockAccessorWarning()
        : undefined
  if (w !== undefined) {
    if (typeof warn === 'function') warn(w)
    else if (!warn.includes(w)) warn.push(w)
  }

  return e.body
}

export function asyncAccessorWarning(): string {
  return 'An `async` accessor (`() => { … await … }`) has no native lowering — its value is a Promise on the web, and natively it would read as the body\'s bare value or an empty value. Load the data with a query / fetch hook or in an `effect` that sets a signal, and read the signal.'
}

/** An immediately invoked value block: `(() => { …; return x })()`. */
function invokedValueBlockOf(e: ExprIR): StatementIR[] | undefined {
  if (e.kind !== 'call' || e.args.length > 0) return undefined

  return valueBlockOf(e.callee)
}

/**
 * The warning for a block-bodied accessor that reached an accessor position unlifted. Emitted by both emitters'
 * accessor unwrap, so the text is shared and identical on both targets.
 */
export function blockAccessorWarning(): string {
  return 'A block-bodied accessor (`() => { const x = …; return x }`) in this position has no native lowering — it would read as an empty value. A block lowers only when every path returns a value and none returns JSX. Block accessors lower when written directly on a control-flow element (`<For each>`, `<Show when>`) or a primitive, or as a child, at the component\'s own JSX level; inside a callback (a `<For>` row, a render prop) or on a user component\'s prop, write an expression body (`() => list().filter(…)`) or move the statements into a component-level `computed(() => { … })` and pass it.'
}

/**
 * A block-bodied zero-parameter arrow passed to a user component's prop that the component DECLARES as a value
 * (`title: string`, not `() => string`): `<Label title={() => { const k = n(); return `v${k}` }} />`. A user
 * component's prop is never lifted (it could be a callback), so the arrow reaches the call as a closure where the
 * component takes a value — a type error on both targets. Named here, with the fix, instead of the Swift build
 * failing with no warning or Kotlin naming an unrelated "multi-statement callback". `expected` is the prop's declared
 * type with its optionality unwrapped; an undeclared or function-typed prop is not this shape.
 */
export function blockOnValuePropWarning(tag: string, prop: string, value: ExprIR, expected: TypeIR | undefined): string | undefined {
  if (expected === undefined || expected.kind === 'function' || expected.kind === 'unknown') return undefined
  if (expected.kind === 'union' && expected.branches.some((b) => b.kind === 'function')) return undefined
  const x = value.kind === 'paren' ? value.inner : value
  if (x.kind !== 'arrow' || x.params.length > 0 || x.stmts === undefined || x.stmts.length === 0) return undefined

  return `<${tag} ${prop}>: a block-bodied arrow (\`() => { …; return x }\`) is passed to \`${prop}\`, which \`${tag}\` declares as a value, not a function — natively a user component's prop is not lifted into a computed (it could be a callback), so the arrow is emitted as a closure where a value is expected and the native build fails. Move the statements into a component-level \`computed(() => { … })\` and pass its value (\`${prop}={derived()}\`), or write an expression body.`
}

/**
 * Lift every liftable block accessor in a confirmed component's JSX into a synthetic `computed`, appended to
 * `decls` (after every declaration it can read), named clear of every name the component already binds.
 */
export function liftBlockAccessors(decls: DeclIR[], returnExpr: ExprIR): ExprIR {
  const taken = new Set(decls.map((d) => ('name' in d ? String(d.name) : '')))
  let seq = 0
  const lifted: DeclIR[] = []
  const lift = (stmts: StatementIR[]): ExprIR => {
    let name = `__pyAccessor${seq++}`
    while (taken.has(name)) name = `__pyAccessor${seq++}`
    taken.add(name)
    lifted.push({ kind: 'computed', name, body: stmts })

    return { kind: 'call', callee: madeIdentifier(name), args: [] }
  }
  const liftValue = (e: ExprIR): ExprIR | undefined => {
    const block = valueBlockOf(e) ?? invokedValueBlockOf(e)

    return block === undefined ? undefined : lift(block)
  }

  // Walk the JSX tree at the component's scope. Arrows are not entered: their bodies are another scope.
  const walk = (e: ExprIR): ExprIR => {
    switch (e.kind) {
      case 'jsx-element': {
        const values = hostsValues(e.tag)
        const attrs = e.attrs.map((a) => {
          if (a.kind !== 'attr') return a
          const replaced = values ? liftValue(a.value) : undefined
          return replaced === undefined ? { ...a, value: walk(a.value) } : { ...a, value: replaced }
        })
        const children = e.children.map((c): ChildIR => {
          if (c.kind !== 'expr') return c
          const replaced = values ? liftValue(c.expr) : undefined
          return replaced === undefined ? { ...c, expr: walk(c.expr) } : { ...c, expr: replaced }
        })

        return locatedAs(e, { ...e, attrs, children })
      }
      case 'jsx-fragment':
        return {
          ...e,
          children: e.children.map((c): ChildIR => {
            if (c.kind !== 'expr') return c
            const replaced = liftValue(c.expr)
            return replaced === undefined ? { ...c, expr: walk(c.expr) } : { ...c, expr: replaced }
          }),
        }
      case 'paren':
        return { ...e, inner: walk(e.inner) }
      case 'ternary':
        return { ...e, then: walk(e.then), otherwise: walk(e.otherwise) }
      case 'logical':
        return { ...e, right: walk(e.right) }
      default:
        return e
    }
  }

  const out = walk(returnExpr)
  decls.push(...lifted)

  return out
}
