// Elements in a place where iOS and Android write a text.
//
// A child that the emitters have no view for is a value, and a value is written into a string. `{items.map((i) => <Row />)}`
// gives elements in such a form, and so does a `const` that holds one: the screen showed the description of a view. Nobody
// means that, so the build stops at the line and says what to write. A helper of the app that is called alone, `{row('a')}`,
// has a message of its own (`jsx-helper-call.ts`).

import { exprContainsJsx } from './expr-utils'
import { walkScoped } from './scope-resolve'
import { irSideTable, thrownIn } from './source-location'
import type { ComponentIR, DeclIR, ExprIR, ModuleDeclIR, StatementIR, TypeIR } from './types'

/** The reads of a name that gives elements: of a `const`, a computed or a function, the `rows` of `{rows}` and of `{rows()}`. */
const givingReads = irSideTable(new WeakSet<object>())

/** The calls that make a list of what their callback gives, and those that hand on what the list has. */
const MAKES = new Set(['map', 'flatMap'])
const HANDS_ON = new Set(['at', 'concat', 'filter', 'find', 'findLast', 'flat', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted'])

/** The part of `e` that makes its value an element, or a list that holds elements. */
function givenBy(e: ExprIR, gives: (name: ExprIR) => boolean): ExprIR | undefined {
  const first = (...parts: readonly ExprIR[]): ExprIR | undefined => {
    for (const part of parts) {
      const given = givenBy(part, gives)
      if (given !== undefined) return given
    }

    return undefined
  }
  switch (e.kind) {
    case 'jsx-element':
    case 'jsx-fragment':
      return e
    case 'identifier':
      return gives(e) ? e : undefined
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
      return exprContainsJsx(e) ? e : first(e.body)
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

/** What `d` gives when it is read, or called. */
function valuesOf(d: DeclIR): readonly ExprIR[] {
  const returned = (body: readonly StatementIR[] = []): ExprIR[] => body.flatMap((s) => (s.kind === 'return' && s.expr !== undefined ? [s.expr] : []))
  if (d.kind === 'value') return [d.expr]
  if (d.kind === 'computed') return d.expr === undefined ? returned(d.body) : [d.expr]

  return d.kind === 'function' ? returned(d.body) : []
}

/**
 * Find the reads of every name that gives elements, before a target's emit: which declaration a name means depends on where
 * it stands. `helpers` are the components and the view functions that the file can call.
 */
export function findGivenElements(components: readonly ComponentIR[], moduleDecls: readonly ModuleDeclIR[], helpers: Iterable<string>): void {
  const inFile = new Set(helpers)
  const isIn = (names: ReadonlySet<string>) => (e: ExprIR): boolean => e.kind === 'identifier' && names.has(e.name)
  for (const d of moduleDecls) if (givenBy(d.initial, isIn(inFile)) !== undefined) inFile.add(d.name)
  for (const c of components) {
    const own = new Set([...c.decls.flatMap((d) => ('name' in d ? [d.name] : [])), ...(c.propsParamName === undefined ? c.props.map((p) => p.name) : [])])
    const names = new Set([...inFile].filter((name) => !own.has(name)))
    for (const d of c.decls) if (valuesOf(d).some((e) => givenBy(e, isIn(names)) !== undefined)) names.add((d as { name: string }).name)
    for (const root of [c.returnExpr, ...c.decls.flatMap(valuesOf)]) {
      walkScoped(root, [], (e, isBound) => {
        if (e.kind === 'identifier' && names.has(e.name) && !isBound(e.name)) givingReads.add(e)

        return false
      })
    }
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
function instead(given: ExprIR, written: ExprIR, typeOf: (e: ExprIR) => TypeIR): string {
  if (given.kind === 'call' && given.callee.kind === 'member' && MAKES.has(given.callee.property)) {
    const { object, property } = given.callee
    const [row] = given.args
    const [item = 'item'] = row?.kind === 'arrow' ? row.params : []
    const list = spelled(object)
    const type = typeOf(object)
    const key = type.kind === 'array' && ['string', 'number'].includes(type.element.kind) ? item : `${item}.id`

    return `\`${list ?? '…'}.${property}(…)\` gives a list of elements, which ${AS_TEXT}. Write \`<For each={${list ?? 'items'}} by={(${item}) => ${key}}>{(${item}) => …}</For>\`.`
  }
  if (given.kind === 'identifier') return `\`${given.name}\` gives elements, which ${AS_TEXT}. Write them where they are shown, and a list of them as a \`<For>\`.`
  if (written.kind === 'arrow') return `A function gives an element here, which ${AS_TEXT}. Leave the function out: \`{open() && <Text>…</Text>}\`, not \`{() => open() && <Text>…</Text>}\`.`

  return `An element stands inside a text or an expression here, which ${AS_TEXT}. Write the element beside the text, in a condition, in a \`<Show>\` or in a \`<For>\`.`
}

/** Stop the build when `e`, which is about to be written into a string, gives elements. `written` is the child it comes from. */
export function refuseElementsAsText(e: ExprIR, written: ExprIR, typeOf: (e: ExprIR) => TypeIR): void {
  const given = givenBy(e, (name) => givingReads.has(name)) ?? (exprContainsJsx(e) ? e : undefined)
  if (given !== undefined) throw thrownIn(given, new Error(`[Pyreon] ${instead(given, written, typeOf)}`))
}
