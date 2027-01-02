// Elements in a place where iOS and Android write a text.
//
// A child that the emitters have no view for is a value, and a value is written into a string. `{items.map((i) => <Row />)}`
// gives elements in such a form, and so does a `const` that holds one: the screen showed the description of a view. Nobody
// means that, so the build stops at the line and says what to write. A helper of the app that is called alone, `{row('a')}`,
// has a message of its own (`jsx-helper-call.ts`).

import { resolveForElementKey } from './expr-utils'
import { inferType, type InferenceCtx } from './infer-type'
import { walkScoped } from './scope-resolve'
import { irSideTable, thrownIn } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR, TypeIR } from './types'

/** The reads of a name that gives elements: of a `const`, a computed or a function, the `rows` of `{rows}` and of `{rows()}`. */
const givingReads = irSideTable(new WeakSet<object>())

/** The calls that make a list of what their callback gives, and those that hand on what the list has. */
const MAKES = new Set(['map', 'flatMap'])
const HANDS_ON = new Set(['at', 'concat', 'filter', 'find', 'findLast', 'flat', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted'])

/** The first element that is written inside `e`. How long a list of elements is, is a number. */
function elementIn(e: ExprIR): ExprIR | undefined {
  let found: ExprIR | undefined
  walkScoped(e, [], (x) => {
    if (x.kind === 'jsx-element' || x.kind === 'jsx-fragment') found ??= x

    return found !== undefined || (x.kind === 'member' && x.property === 'length')
  })

  return found
}

/** The part of `e` that makes its value an element, or a list that holds elements. */
function givenBy(e: ExprIR): ExprIR | undefined {
  const first = (...parts: readonly ExprIR[]): ExprIR | undefined => {
    for (const part of parts) {
      const given = givenBy(part)
      if (given !== undefined) return given
    }

    return undefined
  }
  switch (e.kind) {
    case 'jsx-element':
    case 'jsx-fragment':
      return e
    case 'identifier':
      return givingReads.has(e) ? e : undefined
    case 'paren':
      return first(e.inner)
    case 'ternary':
      return first(e.then, e.otherwise)
    case 'logical':
      return e.op === '&&' ? first(e.right) : first(e.left, e.right)
    case 'array':
      return first(...e.elements)
    case 'spread':
      return first(e.argument)
    case 'index':
      return first(e.object)
    case 'arrow':
      return elementIn(e) === undefined ? first(e.body, ...returned(e.stmts)) : e
    case 'call': {
      const { callee } = e
      if (callee.kind !== 'member') return first(callee)
      if (MAKES.has(callee.property)) return first(...e.args) && e

      return HANDS_ON.has(callee.property) ? first(callee.object) : undefined
    }
    default:
      return undefined
  }
}

/** The blocks inside a statement. */
function blocksOf(s: StatementIR): readonly (readonly StatementIR[])[] {
  if (s.kind === 'if') return [s.then, s.elseBody ?? []]
  if (s.kind === 'switch') return s.cases.map((c) => c.body)
  if (s.kind === 'try') return [s.body, s.catchBody ?? [], s.finallyBody ?? []]

  return 'body' in s ? [s.body] : []
}

/** The values that a body returns. A `const` of the body stands for what it holds. */
function returned(body: readonly StatementIR[] = [], outer: ReadonlyMap<string, ExprIR> = new Map()): ExprIR[] {
  const held = new Map([...outer, ...body.flatMap((s) => (s.kind === 'let' ? [[s.name, s.expr] as const] : []))])

  return body.flatMap((s) => {
    if (s.kind !== 'return') return blocksOf(s).flatMap((block) => returned(block, held))
    if (s.expr === undefined) return []

    return [(s.expr.kind === 'identifier' ? held.get(s.expr.name) : undefined) ?? s.expr]
  })
}

/** The code of `d` that is read, or called, and the parameters it has. */
function codeOf(d: DeclIR): { params: readonly string[]; code: ExprIR | readonly StatementIR[] } | undefined {
  if (d.kind === 'value') return { params: [], code: d.expr }
  if (d.kind === 'computed') return { params: [], code: d.expr ?? d.body ?? [] }

  return d.kind === 'function' ? { params: d.params.map((p) => p.name), code: d.body } : undefined
}

/**
 * Find the reads of every name that gives elements, before a target's emit: which declaration a name means depends on where
 * it stands. `helpers` are the components and the view functions that the file can call.
 */
export function findGivenElements(components: readonly ComponentIR[], moduleDecls: readonly ModuleDeclIR[], helpers: Iterable<string>): void {
  const noteReads = (code: ExprIR | readonly StatementIR[], params: readonly string[], names: ReadonlySet<string>): void =>
    walkScoped(code, params, (e, isBound) => {
      if (e.kind === 'identifier' && names.has(e.name) && !isBound(e.name)) givingReads.add(e)

      return false
    })
  const inFile = new Set(helpers)
  for (const d of moduleDecls) {
    noteReads(d.initial, [], inFile)
    if (givenBy(d.initial) !== undefined) inFile.add(d.name)
  }
  for (const c of components) {
    const own = new Set([...c.decls.flatMap((d) => ('name' in d ? [d.name] : [])), ...(c.propsParamName === undefined ? c.props.map((p) => p.name) : [])])
    const names = new Set([...inFile].filter((name) => !own.has(name)))
    // A function may read what stands below it: again, until no name is new.
    for (let known = -1; known !== names.size; ) {
      known = names.size
      for (const d of c.decls) {
        const read = codeOf(d)
        if (read === undefined) continue
        noteReads(read.code, read.params, names)
        const values = 'kind' in read.code ? [read.code] : returned(read.code)
        if (values.some((e) => givenBy(e) !== undefined)) names.add((d as { name: string }).name)
      }
    }
    noteReads(c.returnExpr, [], names)
  }
}

/** `items()` or `props.items`, as it is written; nothing for what does not fit into a message. */
function spelled(e: ExprIR): string | undefined {
  if (e.kind === 'identifier') return e.name
  const inner = e.kind === 'member' ? spelled(e.object) : e.kind === 'call' && e.args.length === 0 ? spelled(e.callee) : undefined
  if (inner === undefined) return undefined

  return e.kind === 'member' ? `${inner}.${e.property}` : `${inner}()`
}

const AS_TEXT = 'iOS and Android would show as a text that describes a view'

/** What to write for `given`, which stands in the child `written`. */
function instead(given: ExprIR, written: ExprIR, ctx: InferenceCtx): string {
  if (given.kind === 'call' && given.callee.kind === 'member' && MAKES.has(given.callee.property)) {
    const { object, property } = given.callee
    const row = given.args[0]?.kind === 'arrow' ? given.args[0].params[0] : undefined
    // `({ name }) => …` has a name of the compiler.
    const item = row === undefined || row.startsWith('__') ? 'item' : row
    const list = spelled(object)
    const type = inferType(object, ctx)
    const key = resolveForElementKey(type.kind === 'array' ? type.element : undefined, ctx.structs).kind
    const by = { self: item, id: `${item}.id`, unknown: `${item}.id`, 'no-id': '…' }[key]

    return `\`${list ?? '…'}.${property}(…)\` gives a list of elements, which ${AS_TEXT}. Write \`<For each={${list ?? 'items'}} by={(${item}) => ${by}}>{(${item}) => …}</For>\`${key === 'no-id' ? ', with something in `by` that is different for each row' : ''}.`
  }
  if (given.kind === 'identifier') return `\`${given.name}\` gives elements, which ${AS_TEXT}. Write them where they are shown, and a list of them as a \`<For>\`.`
  if (written.kind === 'arrow') {
    const [value] = written.params
    const rest = value === undefined || value.startsWith('__') ? '' : `, and read the value of \`${value}\` from where it comes`

    return `A function gives an element here, which ${AS_TEXT}. Leave the function out${rest}: \`{open() && <Text>…</Text>}\`, not \`{() => open() && <Text>…</Text>}\`.`
  }

  return `An element stands inside a text or an expression here, which ${AS_TEXT}. Write the element beside the text, in a condition, in a \`<Show>\` or in a \`<For>\`.`
}

/** Stop the build when `e`, which is about to be written into a string, gives elements. `written` is the child it comes from. */
export function refuseElementsAsText(e: ExprIR, written: ExprIR, ctx: InferenceCtx): void {
  const given = givenBy(e) ?? elementIn(e)
  if (given !== undefined) throw thrownIn(given, new Error(`[Pyreon] ${instead(given, written, ctx)}`))
}
