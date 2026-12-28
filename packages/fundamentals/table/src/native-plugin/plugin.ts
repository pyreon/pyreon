// How `@pyreon/table` crosses to native: `const t = createTableState({ data, columns, pageSize })` lowers to the
// `PyreonTableState` engine both runtimes ship (the dependency-free sort / filter / paginate / select core of the
// web package). v1 lowers `data: () => <expr>` (the reactive row source), `columns: [{ id }]` (string ids, the
// default `row[id]` accessor) and an optional numeric `pageSize`; anything else reports why and declines. The
// TanStack-backed `useTable` is the web render surface and has no native analogue.
//
// The engine reads its source through a closure over the component's own state, so on SwiftUI the source is bound
// in `.onAppear` (a `@State` initializer cannot capture `self`) and on Compose it is passed to the constructor
// (`remember` runs sequentially, so the closure can name the row signal directly).

import {
  staticPropKey,
  unwrapTypeLayers,
  type CallRecognizer,
  type CompilerPlugin,
  type DeclEmitter,
  type ExprIR,
  type ExtDecl,
  type ReceiverLowering,
  type ReceiverSite,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { tableStubs } from './stubs'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

const TABLE_TYPE = 'table-state'
export const TABLE_PLUGIN_NAME = '@pyreon/table'

/** A lowered callback option: its parameter names (absent ones `undefined`) and its expression body. */
interface TableCallback {
  readonly params: readonly (string | undefined)[]
  readonly body: ExprIR
}

interface TableColumnPayload {
  readonly id: string
  /** `accessor: (row) => <expr>`; absent means the default `row[id]`. */
  readonly accessor?: TableCallback
}

interface TablePayload {
  readonly dataBody: ExprIR
  readonly pageSize: number
  readonly columns: readonly TableColumnPayload[]
  /** `rowId: (row, index) => <string>`. */
  readonly rowId?: TableCallback
  /** `filterFn: (row, query) => <boolean>`. */
  readonly filterFn?: TableCallback
}

const payloadOf = (decl: ExtDecl): TablePayload => decl.payload as unknown as TablePayload

/** The properties the engine exposes as stored values: the web reads them as signals, so the call drops its parentheses. */
const PROPERTY_READS: ReadonlySet<string> = new Set(['page', 'sortColumn', 'sortDirection', 'filterValue'])

const isProperty = (node: AnyNode): boolean => node?.type === 'Property' || node?.type === 'ObjectProperty'

// Every option is either lowered or REFUSED BY NAME: a recognizer that skips what it does not read compiles a table
// that sorts, filters or selects by something else than the web does, with nothing to say so.
const recognizeTable: CallRecognizer = (_call, ctx) => {
  const name = ctx.declName
  const decline = (why: string): undefined => {
    ctx.report(`createTableState declaration \`${name}\`: ${why} Falling back to silent-drop.`)

    return undefined
  }
  const configArg = unwrapTypeLayers(ctx.args[0] as AnyNode | undefined)
  if (!configArg || configArg.type !== 'ObjectExpression') {
    return decline('argument must be an object literal { data, columns, pageSize } to lower natively.')
  }

  /** `(a, b) => <expr>` with at most `max` plain parameters, or the reason it cannot lower. */
  const callback = (option: string, node: AnyNode | undefined, max: number, shape: string): TableCallback | string => {
    if (node?.type !== 'ArrowFunctionExpression' || node.body?.type === 'BlockStatement') {
      return `\`${option}\` must be an inline expression-body arrow (\`${shape}\`) to lower natively.`
    }
    const params = (node.params as AnyNode[] | undefined) ?? []
    if (params.length > max || params.some((p) => p?.type !== 'Identifier')) {
      return `\`${option}\` takes ${max === 1 ? 'one plain parameter' : `at most ${max} plain parameters`} natively (\`${shape}\`).`
    }

    return { params: params.map((p) => p.name as string), body: ctx.expr(node.body as AnyNode) }
  }

  /** One `columns` entry, the reason it cannot lower, or `null` after a dynamic key was reported. */
  const parseColumn = (col: AnyNode | undefined): TableColumnPayload | string | null => {
    if (col?.type !== 'ObjectExpression') return 'each `columns` entry must be an object literal `{ id }` (no spread, no variable) to lower natively.'
    let id: string | undefined
    let accessor: TableCallback | undefined
    for (const cp of (col.properties as AnyNode[] | undefined) ?? []) {
      if (!isProperty(cp)) return 'a spread in a column cannot be read at compile time; write the column inline.'
      if (ctx.hasDynamicKey(cp)) {
        ctx.warnDynamicKey(cp, `createTableState declaration \`${name}\`: column`)

        return null
      }
      const columnKey = staticPropKey(cp)
      const cv = unwrapTypeLayers(cp.value as AnyNode | undefined)
      if (columnKey === 'id') {
        const text = ctx.staticString(cv)
        if (text === null) return 'a column `id` must be a string literal (or a module-scope `const` holding one) to lower natively.'
        id = text
      } else if (columnKey === 'accessor') {
        const cb = callback('accessor', cv, 1, '(row) => row.name')
        if (typeof cb === 'string') return cb
        accessor = cb
      } else {
        return `column option \`${columnKey ?? '?'}\` has no native counterpart (a column is \`{ id, accessor }\`).`
      }
    }
    if (id === undefined) return 'every column needs a string `id` to lower natively.'

    return accessor === undefined ? { id } : { id, accessor }
  }

  let dataBody: ExprIR | undefined
  let pageSize = 0
  let rowId: TableCallback | undefined
  let filterFn: TableCallback | undefined
  const columns: TableColumnPayload[] = []
  for (const prop of (configArg.properties as AnyNode[] | undefined) ?? []) {
    if (!isProperty(prop)) return decline('a spread in the options cannot be read at compile time; write the options inline.')
    if (ctx.hasDynamicKey(prop)) {
      ctx.warnDynamicKey(prop, `createTableState declaration \`${name}\`: config`)

      return undefined
    }
    const keyName = staticPropKey(prop)
    const valueNode = unwrapTypeLayers(prop.value as AnyNode | undefined)
    if (keyName === 'data') {
      if ((valueNode?.type === 'ArrowFunctionExpression' || valueNode?.type === 'FunctionExpression') && valueNode.body?.type !== 'BlockStatement') {
        dataBody = ctx.expr(valueNode.body as AnyNode)
      }
    } else if (keyName === 'pageSize') {
      const literal = unwrapTypeLayers(ctx.resolveStatic(valueNode) as AnyNode | undefined)
      if (literal?.type !== 'Literal' || typeof literal.value !== 'number' || !Number.isInteger(literal.value) || literal.value < 0) {
        return decline('`pageSize` must be a whole-number literal (or a module-scope `const` holding one) to lower natively.')
      }
      pageSize = literal.value
    } else if (keyName === 'rowId') {
      const cb = callback('rowId', valueNode, 2, '(row, index) => String(row.id)')
      if (typeof cb === 'string') return decline(cb)
      rowId = cb
    } else if (keyName === 'filterFn') {
      // The web hands the predicate its columns as a third argument; natively a column is the engine's typed
      // accessor, not the author's object, so a predicate that takes it has nothing equivalent to read.
      const cb = callback('filterFn', valueNode, 2, '(row, query) => row.name.includes(query)')
      if (typeof cb === 'string') return decline(`${cb} Its third parameter (\`columns\`) is not available natively; read the row's fields directly.`)
      filterFn = cb
    } else if (keyName === 'columns') {
      if (valueNode?.type !== 'ArrayExpression') return decline('`columns` must be an array literal of `{ id }` objects to lower natively.')
      for (const el of (valueNode.elements as AnyNode[] | undefined) ?? []) {
        const parsed = parseColumn(unwrapTypeLayers(el))
        if (parsed === null) return undefined
        if (typeof parsed === 'string') return decline(parsed)
        columns.push(parsed)
      }
    } else {
      return decline(`option \`${keyName ?? '?'}\` has no native counterpart (the engine reads data, columns, pageSize, rowId and filterFn).`)
    }
  }

  if (!dataBody) return decline('`data` must be an expression-body getter (`() => rows`) to lower natively.')
  if (columns.length === 0) return decline('needs at least one `columns: [{ id }]` entry with a string id to lower natively (v1).')

  return {
    type: TABLE_TYPE,
    payload: { dataBody, pageSize, columns, ...(rowId ? { rowId } : {}), ...(filterFn ? { filterFn } : {}) } as never,
  }
}

/** The element type of the rows the data getter yields, or `unknown` when it is not an array. */
const rowElement = (type: TypeIR): TypeIR => (type.kind === 'array' ? type.element : { kind: 'unknown' })

type Target = 'swift' | 'kotlin'
type Emit = Parameters<DeclEmitter['swift']>[1]

const NUMBER: TypeIR = { kind: 'number' }
const STRING: TypeIR = { kind: 'string' }

/** `T` and whether it is nullable, for `T | null` / `T | undefined`; any other type as itself. */
function nullable(type: TypeIR | undefined): { inner: TypeIR | undefined; optional: boolean } {
  if (type?.kind !== 'union') return { inner: type, optional: false }
  const rest = type.branches.filter((b) => b.kind !== 'null' && b.kind !== 'undefined')

  return rest.length === 1 && rest.length < type.branches.length ? { inner: rest[0], optional: true } : { inner: type, optional: false }
}

interface Built {
  code: string
  /** False when the value's JS text could not be derived from its type; the caller names it. */
  known: boolean
}

/** A fresh binding name for a nested closure, so an array of arrays does not shadow its own element. */
let _bindingDepth = 0
const fresh = (): string => `__c${_bindingDepth++}`

/**
 * The JS text of a value (`String(value)`), by its type: what the web's `compareValues` and default filter read for
 * anything that is not a number or absent. A boolean is `true` / `false`, an array is its elements' texts joined by
 * `,` (an absent element is empty), and an object is `[object Object]`, as on the web.
 */
function jsText(target: Target, type: TypeIR | undefined, value: string, ctx: Emit): Built {
  const swift = target === 'swift'
  if (type?.kind === 'string') return { code: value, known: true }
  if (type?.kind === 'number') return { code: `pyreonNumberString(${value})`, known: true }
  if (type?.kind === 'boolean') return { code: swift ? `String(${value})` : `(${value}).toString()`, known: true }
  if (type?.kind === 'array') return arrayText(target, type.element, value, ctx)
  if (type?.kind === 'object' || (type?.kind === 'typeRef' && ctx.rowFields(type).length > 0)) return { code: '"[object Object]"', known: true }
  if (type !== undefined && isStringEnum(type, ctx)) return { code: `${/^[\w$.]+$/.test(value) ? value : `(${value})`}.rawValue`, known: true }

  // A type whose JS text is not derivable here (a mixed union, an unresolved name): its native text form.
  return { code: swift ? `"\\(${value})"` : `"${'$'}{${value}}"`, known: false }
}

/** The JS text of an array: its elements' texts joined by `,`, an absent element empty. */
function arrayText(target: Target, element: TypeIR, value: string, ctx: Emit): Built {
  const swift = target === 'swift'
  const item = fresh()
  const { inner, optional } = nullable(element)
  let text: Built
  if (optional) {
    const present = fresh()
    const some = jsText(target, inner, present, ctx)
    text = { code: swift ? `${item}.map { ${present} in ${some.code} } ?? ""` : `${item}?.let { ${present} -> ${some.code} } ?: ""`, known: some.known }
  } else {
    text = jsText(target, inner, item, ctx)
  }

  return {
    code: swift ? `(${value}).map { ${item} in ${text.code} }.joined(separator: ",")` : `(${value}).joinToString(",") { ${item} -> ${text.code} }`,
    known: text.known,
  }
}

/**
 * Whether `type` is a string-literal union or a string `enum`: an enum natively, but the string itself on the web. Asked
 * of the compiler's own String-position rule (`EmitContext.asString`), so the table reads such a value exactly where
 * every other String position does: its raw value, never the native case name.
 */
function isStringEnum(type: TypeIR, ctx: Emit): boolean {
  if (type.kind !== 'typeRef') return false
  const probe: ExprIR = { kind: 'identifier', name: '__pyreonEnumProbe' }

  return ctx.withBindings([{ name: probe.name, type }], () => ctx.asString(probe) !== ctx.expr(probe))
}

/** A `Date`: epoch milliseconds natively, but the web sorts and filters it by its local-time text (`String(date)`). */
const isDate = (type: TypeIR | undefined): boolean => type?.kind === 'number' && (type as { date?: boolean }).date === true

/** A cell for a value that is present: a number as a number, anything else as its JS text. */
function presentCell(target: Target, type: TypeIR | undefined, value: string, ctx: Emit): Built {
  const swift = target === 'swift'
  if (type?.kind === 'number') return { code: swift ? `PyreonCell.number(Double(${value}))` : `PyreonCell.Num((${value}).toDouble())`, known: !isDate(type) }
  const text = jsText(target, type, value, ctx)

  return { code: swift ? `PyreonCell.string(${text.code})` : `PyreonCell.Str(${text.code})`, known: text.known }
}

/**
 * A `PyreonCell` for a column value, chosen by its type, as the web's `compareValues` / default filter read it from
 * `unknown`: absent is an empty cell, a number is a number, and everything else is its JS text. `otherwise` is the
 * cell to use when the value is absent (`a ?? b`); without it an absent value is the empty cell.
 */
function cell(target: Target, type: TypeIR | undefined, expr: string, ctx: Emit, otherwise?: string): Built {
  const { inner, optional } = nullable(type)
  const swift = target === 'swift'
  if (!optional) {
    // The two scalar forms keep their short spelling (`.string(x)`), which is what a plain column emits.
    if (inner?.kind === 'string') return { code: swift ? `.string(${expr})` : `PyreonCell.Str(${expr})`, known: true }
    if (inner?.kind === 'number') return { code: swift ? `.number(Double(${expr}))` : `PyreonCell.Num((${expr}).toDouble())`, known: !isDate(inner) }

    return presentCell(target, inner, expr, ctx)
  }
  const present = swift ? '$0' : 'it'
  const some = presentCell(target, inner, present, ctx)
  const none = otherwise ?? (swift ? '.none' : 'PyreonCell.None')

  return { code: swift ? `(${expr}).map { ${some.code} } ?? ${none}` : `(${expr})?.let { ${some.code} } ?: ${none}`, known: some.known }
}

/**
 * The cell of an accessor's BODY. Two shapes have no single native type but a plain meaning cell by cell, so they are
 * built from their parts: `a ?? b` (the cell of `a`, or of `b` when `a` is absent — `r.score ?? '-'` is a number or a
 * string) and `c ? a : b` on a boolean test.
 */
function bodyCell(target: Target, body: ExprIR, ctx: Emit): Built {
  if (body.kind === 'paren') return bodyCell(target, body.inner, ctx)
  const swift = target === 'swift'
  if (body.kind === 'logical' && body.op === '??') {
    const right = bodyCell(target, body.right, ctx)
    const left = cell(target, ctx.inferType(body.left), ctx.expr(body.left, 4), ctx, explicit(target, right.code))

    return { code: left.code, known: left.known && right.known }
  }
  if (body.kind === 'ternary' && ctx.inferType(body.cond).kind === 'boolean') {
    const then = bodyCell(target, body.then, ctx)
    const otherwise = bodyCell(target, body.otherwise, ctx)
    const test = ctx.expr(body.cond, 4)
    const a = explicit(target, then.code)
    const b = explicit(target, otherwise.code)

    return { code: swift ? `((${test}) ? ${a} : ${b})` : `(if (${test}) ${a} else ${b})`, known: then.known && otherwise.known }
  }

  return cell(target, ctx.inferType(body), ctx.expr(body, 4), ctx)
}

/** A Swift cell written with its type (`PyreonCell.string(…)`), for a position where `.string(…)` has no context. */
function explicit(target: Target, code: string): string {
  return target === 'swift' && code.startsWith('.') ? `PyreonCell${code}` : code
}

/** The named report for a cell whose web value has no derivable native counterpart. */
function unknownCellWarning(declName: string, what: string, date: boolean): string {
  const head = `createTableState declaration \`${declName}\`: `
  if (date) {
    return `${head}${what} is a Date. The web sorts and filters a Date by its local-time text (\`String(date)\`), which has no native counterpart, so natively the column is ordered by time and filtered by its epoch milliseconds. Give the column an \`accessor\` that returns the number (\`(row) => row.at.getTime()\`) or the text you want.`
  }

  return `${head}the type of ${what} could not be resolved to a string, a number, a boolean, a string union, an array or an object, so natively it is sorted and filtered by its native text form, which can differ from the web's (a \`string | number\` value sorts as text, never as a number). Give the column an \`accessor\` whose return is annotated, or that returns \`String(value)\`.`
}

/** One column: the default `row[id]` accessor read from the row's own field, or the author's `accessor` body. */
function column(target: Target, c: TableColumnPayload, element: TypeIR, decl: ExtDecl, ctx: Emit): string {
  const swift = target === 'swift'
  const id = ctx.stringLiteral(c.id)
  _bindingDepth = 0
  if (c.accessor === undefined) {
    const field = ctx.rowFields(element).find((x) => x.name === c.id)
    const { code: value, known } = cell(target, field?.type, `${swift ? '$0' : 'it'}.${ctx.ident(c.id)}`, ctx)
    if (!known) ctx.warn(unknownCellWarning(decl.name, `the row's \`${c.id}\` field (column \`${c.id}\`)`, isDate(nullable(field?.type).inner)))

    // A cell that does not read the row (an object's text is the same for every row) must still name the parameter.
    const row = value.includes('$0') ? '' : '_ in '

    return swift ? `PyreonTableColumn(id: ${id}, accessor: { ${row}${value} })` : `PyreonTableColumn(${id}) { ${value} }`
  }
  const row = c.accessor.params[0]
  const { code, known } = ctx.withBindings(row === undefined ? [] : [{ name: row, type: element }], () => bodyCell(target, c.accessor!.body, ctx))
  if (!known) ctx.warn(unknownCellWarning(decl.name, `what the \`accessor\` of column \`${c.id}\` returns`, isDate(nullable(ctx.withBindings(row === undefined ? [] : [{ name: row, type: element }], () => ctx.inferType(c.accessor!.body))).inner)))
  const param = row === undefined ? '_' : ctx.ident(row)

  return swift ? `PyreonTableColumn(id: ${id}, accessor: { ${param} in ${code} })` : `PyreonTableColumn(${id}) { ${param} -> ${code} }`
}

/** A callback option as a native closure of `arity` parameters (`_` for the ones the author did not name). */
function closure(target: Target, cb: TableCallback, types: readonly TypeIR[], ctx: Emit, body: (type: TypeIR, expr: string) => string): string {
  const names = types.map((_, i) => cb.params[i])
  const bindings = names.flatMap((n, i) => (n === undefined ? [] : [{ name: n, type: types[i]! }]))
  const code = ctx.withBindings(bindings, () => body(ctx.inferType(cb.body), ctx.expr(cb.body, 4)))
  const params = names.map((n) => (n === undefined ? '_' : ctx.ident(n))).join(', ')

  return target === 'swift' ? `{ ${params} in ${code} }` : `{ ${params} -> ${code} }`
}

/** The `rowId` / `filterFn` arguments, in the engine's order. */
function callbackArgs(target: Target, decl: ExtDecl, element: TypeIR, ctx: Emit): string {
  const { rowId, filterFn } = payloadOf(decl)
  const swift = target === 'swift'
  let out = ''
  if (rowId !== undefined) {
    const code = closure(target, rowId, [element, NUMBER], ctx, (type, expr) => {
      if (type.kind === 'string') return expr
      if (type.kind === 'number') return `pyreonNumberString(${expr})`
      ctx.warn(
        `createTableState declaration \`${decl.name}\`: \`rowId\` does not return a string or a number, so the native id is its text form, which can differ from the web's. Return \`String(row.id)\`.`,
      )

      return swift ? `"\\(${expr})"` : `"${'$'}{${expr}}"`
    })
    out += swift ? `, rowId: ${code}` : `, rowId = ${code}`
  }
  if (filterFn !== undefined) {
    // The engine's predicate takes the columns third; the author's does not (see `recognizeTable`).
    const two = closure(target, filterFn, [element, STRING], ctx, (_type, expr) => expr)
    const three = swift ? two.replace(' in ', ', _ in ') : two.replace(' -> ', ', _ -> ')
    out += swift ? `, filterFn: ${three}` : `, filterFn = ${three}`
  }

  return out
}

const quoted = (names: Iterable<string>): string => [...names].map((n) => `\`${n}\``).join(', ')

/**
 * The engine is built ONCE, outside the component's body: a stored property's initializer on SwiftUI (which cannot
 * name `self`, so the file does not build) and a `remember` block on Compose (which keeps a prop's first value, so the
 * table would sort and filter by a stale one). A callback that reads the component's own values therefore stops the
 * compile on both targets, naming what it reads, until it lowers (#5304). A warning would not do: Android builds.
 *
 * `data` is bound differently (`setData` on SwiftUI), builds on both targets and follows a signal. A prop, a route
 * param or a platform value behind it, directly or through a computed, a function or a `const`, is not followed, and
 * that is a named warning.
 *
 * A module-scope value with the name of a prop is refused in all of them: natively the prop is read instead.
 */
function checkComponentReads(decl: ExtDecl, ctx: Emit): void {
  const { dataBody, columns, rowId, filterFn } = payloadOf(decl)
  const head = `createTableState declaration \`${decl.name}\`: `
  const component = ctx.component()
  const sites: [string, TableCallback | undefined][] = [
    ...columns.map((c): [string, TableCallback | undefined] => [`the \`accessor\` of column \`${c.id}\``, c.accessor]),
    ['`rowId`', rowId],
    ['`filterFn`', filterFn],
  ]
  const readsOf = (what: string, body: ExprIR, params: readonly string[]): ReturnType<typeof component.reads> => {
    const reads = component.reads(body, params)
    const hidden = [...reads].filter(([, owner]) => owner === 'hidden').map(([name]) => name)
    if (hidden.length === 0) return reads
    throw new Error(
      `[Pyreon] ${head}${what} reads the module-scope ${quoted(hidden)}, and the component \`${component.name}\` has a prop of the same name. Natively a prop is read by its bare name, so the prop would be read instead. Rename one of them.`,
    )
  }
  for (const [what, cb] of sites) {
    if (cb === undefined) continue
    const reads = readsOf(what, cb.body, cb.params.filter((p): p is string => p !== undefined))
    if (reads.size === 0) continue
    throw new Error(
      `[Pyreon] ${head}${what} reads ${quoted(reads.keys())} from the component \`${component.name}\`. Natively the table is built once, outside the component's body, so it would not build on iOS and would keep a prop's first value on Android (#5304). For now a table callback can read its own parameters and module-scope values: carry the value on the row, or in the filter query.`,
    )
  }
  const stale = [...readsOf('`data`', dataBody, [])].filter(([, owner]) => owner !== 'local').map(([name]) => name)
  if (stale.length > 0) {
    ctx.warn(
      `${head}\`data\` reads ${quoted(stale)}, which the native table does not follow: a prop, a route param, a platform value, or something computed from one. It keeps the value it was first given and does not update when that changes (#5304). Read the rows from a signal the component owns.`,
    )
  }
}

const tableDecl: DeclEmitter = {
  // The declaration was a closed `table-state` compiler kind before it moved here; the struct names the compiler
  // derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: TABLE_TYPE,
  lifecycle: {
    // A `.onAppear` on a transparent conditional would restart with every branch flip (see `DeclLifecycle.stableHost`).
    stableHost: true,
    midOrder: 10,
    swift(decl, ctx) {
      return [`.onAppear { ${ctx.ident(decl.name)}.setData { ${ctx.expr(payloadOf(decl).dataBody, 8)} } }`]
    },
  },
  swift(decl, ctx) {
    const { dataBody, pageSize, columns } = payloadOf(decl)
    checkComponentReads(decl, ctx)
    const element = rowElement(ctx.inferType(dataBody))
    const cols = columns.map((c) => column('swift', c, element, decl, ctx)).join(', ')
    const pageArg = pageSize > 0 ? `, pageSize: ${pageSize}` : ''

    return `@State private var ${ctx.ident(decl.name)} = PyreonTableState<${ctx.rowType(element)}>(columns: [${cols}]${pageArg}${callbackArgs('swift', decl, element, ctx)})`
  },
  kotlin(decl, ctx) {
    const { dataBody, pageSize, columns } = payloadOf(decl)
    checkComponentReads(decl, ctx)
    const element = rowElement(ctx.inferType(dataBody))
    const cols = columns.map((c) => column('kotlin', c, element, decl, ctx)).join(', ')
    const pageArg = pageSize > 0 ? `, ${pageSize}` : ''

    return `val ${ctx.ident(decl.name)} = remember { PyreonTableState<${ctx.rowType(element)}>({ ${ctx.expr(dataBody, 2)} }, listOf(${cols})${pageArg}${callbackArgs('kotlin', decl, element, ctx)}) }`
  },
}

/** `t.page()` — a property read on the engine, spelled as the stored value; its METHODS (rows / pageCount / toggleSort / …) keep their parentheses. */
function propertyRead(site: ReceiverSite, ctx: { ident(name: string): string }): string | undefined {
  if (site.kind !== 'call') return undefined
  const { callee, args } = site.expr
  if (
    args.length !== 0 ||
    callee.kind !== 'member' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== site.receiver.name ||
    !PROPERTY_READS.has(callee.property)
  ) {
    return undefined
  }
  return `${ctx.ident(callee.object.name)}.${ctx.ident(callee.property)}`
}

const tableReceiver: ReceiverLowering = {
  swift: { expr: propertyRead },
  kotlin: { expr: propertyRead },
}

/**
 * The `@pyreon/table` native plugin. Shipped by `@pyreon/table` itself and discovered from its manifest
 * (`pyreon.native.plugin`) when a source file imports the package.
 */
export const tablePlugin: CompilerPlugin = {
  name: TABLE_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/table'],
  calls: { createTableState: recognizeTable },
  decls: { [TABLE_TYPE]: tableDecl },
  receivers: { [TABLE_TYPE]: tableReceiver },
  // `createTableState` lowers; the TanStack-backed render surface (getRowModel / getVisibleCells / flexRender) does not.
  unlowered: {
    '@pyreon/table': {
      supported: ['createTableState'],
      advice:
        "`createTableState({ data, columns, pageSize })` LOWERS to the native PyreonTableState engine — render its `rows()` with `<For>` + primitives. The TanStack-backed `useTable` (getRowModel / getVisibleCells / flexRender) is the WEB render surface with no native analogue; keep it behind a `<Web>` branch",
    },
  },
  stubs: tableStubs,
}
