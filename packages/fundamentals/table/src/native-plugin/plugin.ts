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

/**
 * A `PyreonCell` for a column value, chosen by its type: a string, a number, or (absent) `none` — what the web's
 * `compareValues` / default filter read from `unknown`. `known` is false for a type the cell cannot carry faithfully
 * (an object, an array, a mixed union): it is stringified so comparison stays defined, and the caller says so.
 */
function cell(target: Target, type: TypeIR | undefined, expr: string): { code: string; known: boolean } {
  const { inner, optional } = nullable(type)
  const swift = target === 'swift'
  const wrap = (value: string): string | undefined => {
    if (inner?.kind === 'string') return swift ? `PyreonCell.string(${value})` : `PyreonCell.Str(${value})`
    if (inner?.kind === 'number') return swift ? `PyreonCell.number(Double(${value}))` : `PyreonCell.Num((${value}).toDouble())`

    return undefined
  }
  if (optional) {
    const some = wrap(swift ? '$0' : 'it')
    if (some !== undefined) return { code: swift ? `(${expr}).map { ${some} } ?? .none` : `(${expr})?.let { ${some} } ?: PyreonCell.None`, known: true }
  } else {
    if (inner?.kind === 'string') return { code: swift ? `.string(${expr})` : `PyreonCell.Str(${expr})`, known: true }
    if (inner?.kind === 'number') return { code: swift ? `.number(Double(${expr}))` : `PyreonCell.Num((${expr}).toDouble())`, known: true }
  }
  // Total fallback (bool / enum / unknown): stringify so comparison stays defined.
  return { code: swift ? `.string("\\(${expr})")` : `PyreonCell.Str("${'$'}{${expr}}")`, known: inner?.kind === 'boolean' }
}

/** One column: the default `row[id]` accessor read from the row's own field, or the author's `accessor` body. */
function column(target: Target, c: TableColumnPayload, element: TypeIR, decl: ExtDecl, ctx: Emit): string {
  const swift = target === 'swift'
  const id = ctx.stringLiteral(c.id)
  if (c.accessor === undefined) {
    const field = ctx.rowFields(element).find((x) => x.name === c.id)
    const value = cell(target, field?.type, `${swift ? '$0' : 'it'}.${ctx.ident(c.id)}`).code

    return swift ? `PyreonTableColumn(id: ${id}, accessor: { ${value} })` : `PyreonTableColumn(${id}) { ${value} }`
  }
  const row = c.accessor.params[0]
  const { code, known } = ctx.withBindings(row === undefined ? [] : [{ name: row, type: element }], () =>
    cell(target, ctx.inferType(c.accessor!.body), ctx.expr(c.accessor!.body, 4)),
  )
  if (!known) {
    ctx.warn(
      `createTableState declaration \`${decl.name}\`: the \`accessor\` of column \`${c.id}\` does not return a string, a number or a boolean, so natively it is sorted and filtered by its text form, which can differ from the web's \`String(value)\`. Return a string or a number.`,
    )
  }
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
    const element = rowElement(ctx.inferType(dataBody))
    const cols = columns.map((c) => column('swift', c, element, decl, ctx)).join(', ')
    const pageArg = pageSize > 0 ? `, pageSize: ${pageSize}` : ''

    return `@State private var ${ctx.ident(decl.name)} = PyreonTableState<${ctx.rowType(element)}>(columns: [${cols}]${pageArg}${callbackArgs('swift', decl, element, ctx)})`
  },
  kotlin(decl, ctx) {
    const { dataBody, pageSize, columns } = payloadOf(decl)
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
