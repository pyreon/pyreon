// The native table of a `createTableState` declaration.
//
// The engine is made ONCE. SwiftUI makes it in a stored property, whose initializer cannot read the view, and Compose in a
// `remember` block, which keeps the first value of a prop. A table whose functions read the component therefore gets its
// options through `follow`, which runs with the component: `body` on SwiftUI, the composable on Compose.

import { type ComponentReadOwner, type DeclEmitter, type EmitBinding, type ExprIR, type ExtDecl, type TypeIR } from '@pyreon/native-compiler/plugin-api'
import { bodyCell, cell, type Emit, explicit, type Target } from './cells'
import { FILTER_COLUMN, TABLE_TYPE } from './names'
import { type ColumnPart, type TableColumnPayload, type TableOption, type TablePayload, takesColumns } from './options'

const payloadOf = (decl: ExtDecl): TablePayload => decl.payload as unknown as TablePayload

const NUMBER: TypeIR = { kind: 'number' }
const STRING: TypeIR = { kind: 'string' }

/** The element type of the rows the data getter yields, or `unknown` when it is not an array. */
const rowElement = (type: TypeIR): TypeIR => (type.kind === 'array' ? type.element : { kind: 'unknown' })

const quoted = (names: Iterable<string>): string => [...names].map((n) => `\`${n}\``).join(', ')

/** An option as an expression of the component, with the names that it binds itself. */
interface Code {
  readonly what: string
  readonly body: ExprIR
  readonly params: readonly string[]
}

const codeOf = (what: string, option: TableOption): Code =>
  'fn' in option ? { what, body: option.fn, params: [] } : { what, body: option.body, params: option.params.filter((p) => p !== undefined) }

/** The code of a list of columns: what is read when the list is made, and what its accessors read. */
function columnCode(parts: readonly ColumnPart[], bound: readonly string[] = []): { made: readonly Code[]; accessors: readonly Code[] } {
  const made: Code[] = []
  const accessors: Code[] = []
  const reads = (body: ExprIR): void => void made.push({ what: '`columns`', body, params: bound })
  const inside = (columns: readonly ColumnPart[], names: readonly string[] = []): void => {
    const inner = columnCode(columns, [...bound, ...names])
    made.push(...inner.made)
    accessors.push(...inner.accessors)
  }
  for (const part of parts) {
    if (part.kind === 'column') {
      reads(part.id)
      if (part.accessor === undefined) continue
      const code = codeOf('the `accessor` of a column', part.accessor)
      accessors.push({ ...code, params: [...bound, ...code.params] })
    } else if (part.kind === 'when') {
      reads(part.cond)
      inside(part.columns)
      inside(part.otherwise)
    } else if (part.kind === 'each') {
      reads(part.list)
      inside(part.columns, part.params)
    } else {
      part.values.forEach(reads)
      inside(part.columns, part.names)
    }
  }

  return { made, accessors }
}

/** What the options are made of: `made` is read once, when the table is made, and `run` whenever the table is asked. */
function codes(payload: TablePayload): { made: readonly Code[]; run: readonly Code[]; data: Code } {
  const { columns, pageSize, rowId, filterFn, dataBody } = payload
  const dynamic = 'parts' in columns ? columnCode(columns.parts) : undefined
  const list = 'parts' in columns ? [] : columns.flatMap((c) => (c.accessor === undefined ? [] : [codeOf(`the \`accessor\` of column \`${c.id}\``, c.accessor)]))

  return {
    made: [...(dynamic?.made ?? []), ...(typeof pageSize === 'number' ? [] : [{ what: '`pageSize`', body: pageSize.expr, params: [] }])],
    run: [...list, ...(dynamic?.accessors ?? []), ...(rowId === undefined ? [] : [codeOf('`rowId`', rowId)]), ...(filterFn === undefined ? [] : [codeOf('`filterFn`', filterFn)])],
    data: { what: '`data`', body: dataBody, params: [] },
  }
}

/** The values of the component that `code` reads. A module-scope value with the name of a prop stops the build: natively the prop is read instead. */
function readsOf(code: Code, decl: ExtDecl, ctx: Emit): readonly ComponentReadOwner[] {
  const component = ctx.component()
  const reads = [...component.reads(code.body, code.params)]
  const hidden = reads.filter(([, owner]) => owner === 'hidden').map(([name]) => name)
  if (hidden.length === 0) return reads.map(([, owner]) => owner)
  throw new Error(
    `[Pyreon] createTableState \`${decl.name}\`: ${code.what} reads the module-scope ${quoted(hidden)}, and the component \`${component.name}\` has a prop of the same name. Natively a prop is read by its bare name, so the prop would be read instead. Rename one of them.`,
  )
}

/** Whether the table gets its options in each run of the component. */
function isFollowed(target: Target, decl: ExtDecl, ctx: Emit): boolean {
  const { made, run, data } = codes(payloadOf(decl))
  const owners = (list: readonly Code[]): readonly ComponentReadOwner[] => list.flatMap((c) => readsOf(c, decl, ctx))
  const isOfRun = (owner: ComponentReadOwner): boolean => owner !== 'local'
  // Each is asked, for the names that `readsOf` refuses.
  const [madeOwners, runOwners, dataOwners] = [owners(made), owners(run), owners([data])]

  return dataOwners.some(isOfRun) || (target === 'swift' ? madeOwners.length > 0 || runOwners.length > 0 : runOwners.some(isOfRun))
}

/** The rows: the expression, and its type. */
function rowsOf(dataBody: ExprIR, ctx: Emit): { expr: ExprIR; type: TypeIR } {
  const isFunction = dataBody.kind === 'call' && dataBody.args.length === 0 && dataBody.callee.kind === 'arrow'

  return isFunction ? ctx.called(dataBody.callee, []) : { expr: dataBody, type: ctx.inferType(dataBody) }
}

/** The type of a row. */
function elementOf(decl: ExtDecl, data: TypeIR, ctx: Emit): TypeIR {
  const element = rowElement(data)
  if (element.kind === 'unknown') {
    ctx.warnOnce(`createTableState \`${decl.name}\`: the type of its rows is not known here, so on iOS and Android no column can read a row. Give the list that \`data\` returns a type: \`signal<Row[]>([])\`.`)
  }

  return element
}

/** The closure for `option`, whose parameters have `types`. `body` writes what it gives. */
function closure(target: Target, option: TableOption, types: readonly TypeIR[], ctx: Emit, body: (e: ExprIR, type: TypeIR) => string): string {
  const swift = target === 'swift'
  const arrow = (params: string, code: string): string => (swift ? `{ ${params} in ${code} }` : `{ ${params} -> ${code} }`)
  if ('fn' in option) {
    const args = types.map((type, i) => ({ name: `__pyArg${i}`, type }))

    return ctx.withBindings(args, () => {
      const { expr, type } = ctx.called(option.fn, args)

      return arrow(args.map((a) => a.name).join(', '), body(expr, type))
    })
  }
  const names = types.map((_, i) => option.params[i])
  const bindings = names.flatMap((n, i): EmitBinding[] => (n === undefined ? [] : [{ name: n, type: types[i]! }]))

  return ctx.withBindings(bindings, () => arrow(names.map((n) => (n === undefined ? '_' : ctx.ident(n))).join(', '), body(option.body, ctx.inferType(option.body))))
}

/** The accessor of a column, as the engine takes it. */
const accessorCode = (target: Target, option: TableOption, element: TypeIR, ctx: Emit): string =>
  closure(target, option, [element], ctx, (e, type) => ('fn' in option ? cell(target, type, ctx.expr(e, 4), ctx) : bodyCell(target, e, ctx)))

/** One column whose id the source gives: the author's `accessor`, or the row's own field, read by its name. */
function column(target: Target, c: TableColumnPayload, element: TypeIR, ctx: Emit): string {
  const swift = target === 'swift'
  const id = ctx.stringLiteral(c.id)
  if (c.accessor !== undefined) {
    const code = accessorCode(target, c.accessor, element, ctx)

    return swift ? `PyreonTableColumn(id: ${id}, accessor: ${code})` : `PyreonTableColumn(${id}) ${code}`
  }
  const field = ctx.rowFields(element).find((x) => x.name === c.id)
  // The engine reads it, and finds nothing: the row has no such field.
  if (field === undefined && ctx.rowFields(element).length > 0) return swift ? `PyreonTableColumn(id: ${id})` : `PyreonTableColumn(${id})`
  const value = cell(target, field?.type, `${swift ? '$0' : 'it'}.${ctx.ident(c.id)}`, ctx)
  // A cell that does not read the row (an object's text is the same for every row) must still name the parameter.
  const row = value.includes('$0') ? '' : '_ in '

  return swift ? `PyreonTableColumn(id: ${id}, accessor: { ${row}${value} })` : `PyreonTableColumn(${id}) { ${value} }`
}

/** `e` as a test of an `if`. */
const test = (e: ExprIR, ctx: Emit): string => ctx.expr(ctx.inferType(e).kind === 'boolean' ? e : { kind: 'unary', op: '!', argument: { kind: 'unary', op: '!', argument: e } }, 4)

/** The statements that add `parts` to the list `__pyColumns`. */
function added(target: Target, parts: readonly ColumnPart[], element: TypeIR, ctx: Emit): string {
  const swift = target === 'swift'
  const one = (part: ColumnPart): string => {
    if (part.kind === 'column') {
      const id = ctx.asString(part.id)
      const accessor = part.accessor === undefined ? undefined : accessorCode(target, part.accessor, element, ctx)
      if (swift) return `__pyColumns.append(PyreonTableColumn(id: ${id}${accessor === undefined ? '' : `, accessor: ${accessor}`}))`

      // `this`: the component may have an `add` of its own.
      return `this.add(PyreonTableColumn(${id})${accessor === undefined ? '' : ` ${accessor}`})`
    }
    if (part.kind === 'when') {
      const [then, otherwise] = [added(target, part.columns, element, ctx), added(target, part.otherwise, element, ctx)]
      const cond = test(part.cond, ctx)

      return `if ${swift ? cond : `(${cond})`} { ${then} }${otherwise === '' ? '' : ` else { ${otherwise} }`}`
    }
    if (part.kind === 'with') {
      const bindings = part.names.map((name, i) => ({ name, type: ctx.inferType(part.values[i]!) }))
      const constant = (name: string, value: string): string => `${swift ? 'let' : 'val'} ${name} = ${value}`
      const values = part.values.map((e) => ctx.expr(e, 4))
      // Every value is read before the first name is there: `columnsOf(last, first)` for `(first, last) => …`.
      const early = values.length > 1 ? values.map((_, i) => `__pyGiven${i}`) : []
      const lets = [...early.map((name, i) => constant(name, values[i]!)), ...part.names.map((name, i) => constant(ctx.ident(name), early[i] ?? values[i]!))]
      const inner = ctx.withBindings(bindings, () => added(target, part.columns, element, ctx))

      return `${swift ? 'do' : 'run'} { ${[...lets, inner].join('; ')} }`
    }
    const list = ctx.expr(part.list, 4)
    const [item, index] = part.params
    const types = [rowElement(ctx.inferType(part.list)), NUMBER]
    const inner = ctx.withBindings(
      part.params.map((name, i) => ({ name, type: types[i] ?? { kind: 'unknown' } })),
      () => added(target, part.columns, element, ctx),
    )
    const name = item === undefined ? '_' : ctx.ident(item)
    if (index === undefined) return swift ? `for ${name} in ${list} { ${inner} }` : `for (${item === undefined ? '__pyItem' : name} in ${list}) { ${inner} }`

    // An index of Kotlin is an `Int`, and a number of the app a `Long`.
    return swift ? `for (${ctx.ident(index)}, ${name}) in ${list}.enumerated() { ${inner} }` : `for ((__pyIndex, ${name}) in ${list}.withIndex()) { val ${ctx.ident(index)} = __pyIndex.toLong(); ${inner} }`
  }

  return parts.map(one).join('; ')
}

/** The list of columns. */
function columnList(target: Target, columns: TablePayload['columns'], element: TypeIR, ctx: Emit): string {
  const swift = target === 'swift'
  if (!('parts' in columns)) {
    const list = columns.map((c) => column(target, c, element, ctx)).join(', ')

    return swift ? `[${list}]` : `listOf(${list})`
  }
  const type = `PyreonTableColumn<${ctx.rowType(element)}>`
  const statements = added(target, columns.parts, element, ctx)

  return swift ? `{ () -> [${type}] in var __pyColumns: [${type}] = []; ${statements}; return __pyColumns }()` : `kotlin.collections.buildList<${type}> { ${statements} }`
}

function pageSizeCode(target: Target, pageSize: TablePayload['pageSize'], ctx: Emit): string | undefined {
  if (typeof pageSize === 'number') return pageSize > 0 ? String(pageSize) : undefined
  const type = ctx.inferType(pageSize.expr)
  const isOptional = type.kind === 'union' && type.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')
  const size = isOptional ? `(${ctx.expr(pageSize.expr, 4)} ${target === 'swift' ? '??' : '?:'} 0)` : ctx.expr(pageSize.expr, 4)

  return target === 'swift' ? `Int(${size})` : `(${size}).toLong()`
}

/** The `rowId` / `filterFn` arguments, in the engine's order. */
function callbackArgs(target: Target, decl: ExtDecl, element: TypeIR, ctx: Emit): readonly string[] {
  const { rowId, filterFn } = payloadOf(decl)
  const swift = target === 'swift'
  const named = (name: string, code: string): string => `${name}${swift ? ':' : ' ='} ${code}`
  const out: string[] = []
  if (rowId !== undefined) {
    const code = closure(target, rowId, [element, NUMBER], ctx, (e, type) => {
      const text = ctx.expr(e, 4)
      if (type.kind === 'string') return text

      // A cell says the JS text of any value.
      return type.kind === 'number' ? `pyreonNumberString(${text})` : `(${explicit(target, cell(target, type, text, ctx))}).jsText ${swift ? '??' : '?:'} ""`
    })
    out.push(named('rowId', code))
  }
  if (filterFn !== undefined) out.push(named('filterFn', filterCode(target, filterFn, element, ctx)))

  return out
}

/** The predicate. The engine gives it its columns third, which most predicates do not take. */
function filterCode(target: Target, filterFn: TableOption, element: TypeIR, ctx: Emit): string {
  const swift = target === 'swift'
  const isWide = takesColumns(filterFn)
  const types: TypeIR[] = [element, STRING, ...(isWide ? [{ kind: 'array' as const, element: { kind: 'typeRef' as const, name: FILTER_COLUMN, args: [element] } }] : [])]
  const code = closure(target, filterFn, types, ctx, (e) => ctx.expr(e, 4))
  if (!isWide) return swift ? code.replace(' in ', ', _ in ') : code.replace(' -> ', ', _ -> ')
  const list = swift ? '__pyAll.map { PyreonFilterColumn($0) }' : '__pyAll.map { PyreonFilterColumn(it) }'

  return swift ? code.replace(', __pyArg2 in ', `, __pyAll in let __pyArg2 = ${list}; return `) : code.replace(', __pyArg2 -> ', `, __pyAll -> val __pyArg2 = ${list}; `)
}

/** The argument that reads any field of a row by its name, for a column id that is only known when the app runs. */
function fieldArg(target: Target, decl: ExtDecl, element: TypeIR, ctx: Emit): readonly string[] {
  if (payloadOf(decl).isOpen !== true) return []
  const swift = target === 'swift'
  const fields = ctx.rowFields(element).filter((f) => f.type.kind !== 'function')
  if (fields.length === 0) return []
  const cases = fields.map((f) => {
    const value = explicit(target, cell(target, f.type, `__pyRow.${ctx.ident(f.name)}`, ctx))

    return swift ? `case ${ctx.stringLiteral(f.name)}: return ${value}` : `${ctx.stringLiteral(f.name)} -> ${value}`
  })

  return [swift ? `field: { __pyRow, __pyId in switch __pyId { ${cases.join('; ')}; default: return .none } }` : `field = { __pyRow, __pyId -> when (__pyId) { ${cases.join('; ')}; else -> PyreonCell.None } }`]
}

/** The options as arguments, after the data. */
function optionArgs(target: Target, decl: ExtDecl, element: TypeIR, ctx: Emit): readonly string[] {
  const { columns, pageSize } = payloadOf(decl)
  const list = columnList(target, columns, element, ctx)
  const size = pageSizeCode(target, pageSize, ctx)
  const args = target === 'swift' ? [`columns: ${list}`, ...(size === undefined ? [] : [`pageSize: ${size}`])] : [list, ...(size === undefined ? [] : [size])]

  return [...args, ...callbackArgs(target, decl, element, ctx)]
}

export const tableDecl: DeclEmitter = {
  // The declaration was a closed `table-state` compiler kind before it moved here; the struct names the compiler
  // derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: TABLE_TYPE,
  lifecycle: {
    // A `.onAppear` on a transparent conditional would restart with every branch flip (see `DeclLifecycle.stableHost`).
    stableHost: true,
    midOrder: 10,
    swift(decl, ctx) {
      if (isFollowed('swift', decl, ctx)) return []

      return [`.onAppear { ${ctx.ident(decl.name)}.setData { ${ctx.expr(rowsOf(payloadOf(decl).dataBody, ctx).expr, 8)} } }`]
    },
    swiftBody(decl, ctx) {
      if (!isFollowed('swift', decl, ctx)) return []
      const { expr, type } = rowsOf(payloadOf(decl).dataBody, ctx)
      const args = [`data: { ${ctx.expr(expr, 8)} }`, ...optionArgs('swift', decl, rowElement(type), ctx)]

      return [`let _ = ${ctx.ident(decl.name)}.follow(${args.join(', ')})`]
    },
  },
  swift(decl, ctx) {
    const element = elementOf(decl, rowsOf(payloadOf(decl).dataBody, ctx).type, ctx)
    const options = isFollowed('swift', decl, ctx) ? [] : optionArgs('swift', decl, element, ctx)

    return `@State private var ${ctx.ident(decl.name)} = PyreonTableState<${ctx.rowType(element)}>(${[...options, ...fieldArg('swift', decl, element, ctx)].join(', ')})`
  },
  kotlin(decl, ctx) {
    const { expr, type } = rowsOf(payloadOf(decl).dataBody, ctx)
    const element = elementOf(decl, type, ctx)
    const data = `{ ${ctx.expr(expr, 2)} }`
    const table = `PyreonTableState<${ctx.rowType(element)}>`
    const field = fieldArg('kotlin', decl, element, ctx)
    if (!isFollowed('kotlin', decl, ctx)) return `val ${ctx.ident(decl.name)} = remember { ${table}(${[data, ...optionArgs('kotlin', decl, element, ctx), ...field].join(', ')}) }`
    const { run, data: rows } = codes(payloadOf(decl))
    const follows = new Set([rows, ...run].flatMap((c) => ctx.component().follows(c.body, c.params).map((e) => ctx.expr(e, 2))))

    return `val ${ctx.ident(decl.name)} = remember { ${table}(${field.join(', ')}) }.follow(${[`listOf<Any?>(${[...follows].join(', ')})`, data, ...optionArgs('kotlin', decl, element, ctx)].join(', ')})`
  },
}
