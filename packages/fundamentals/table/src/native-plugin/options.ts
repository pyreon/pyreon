// The options of `createTableState`, as far as the source gives them.
//
// The compiler reads a table's options where they are written: inline, behind a constant, a spread or a function of the
// file. What depends on the running app (`props.ids.map((id) => ({ id }))`) becomes a list that is built when the table is
// made. An option that is neither stops the build: a table that leaves one out sorts and filters by something else.

import { type ComponentIR, type ExprIR, type ParseRefinement, returnedValue, type StructIR, type TypeIR } from '@pyreon/native-compiler/plugin-api'
import { FILTER_COLUMN, TABLE_PLUGIN_NAME, TABLE_TYPE } from './names'

/** `(row) => row.name`: an arrow with an expression as its body, whose parameters the engine binds. */
export interface TableCallback {
  readonly params: readonly (string | undefined)[]
  readonly body: ExprIR
}

/** Any other function: with statements, or given by its name. */
export interface TableFunction {
  readonly fn: ExprIR
}

export type TableOption = TableCallback | TableFunction

export interface TableColumnPayload {
  readonly id: string
  /** Without one the column shows `row[id]`. */
  readonly accessor?: TableOption
}

/** A part of a list of columns that only the running app knows. */
export type ColumnPart =
  | { readonly kind: 'column'; readonly id: ExprIR; readonly accessor?: TableOption }
  /** `isAdmin ? [{ id: 'email' }] : []` */
  | { readonly kind: 'when'; readonly cond: ExprIR; readonly columns: readonly ColumnPart[]; readonly otherwise: readonly ColumnPart[] }
  /** `ids.map((id, index) => ({ id }))` */
  | { readonly kind: 'each'; readonly list: ExprIR; readonly params: readonly string[]; readonly columns: readonly ColumnPart[] }
  /** The parameters of a function of the file, called with values that the source does not give. */
  | { readonly kind: 'with'; readonly names: readonly string[]; readonly values: readonly ExprIR[]; readonly columns: readonly ColumnPart[] }

export interface TablePayload {
  readonly dataBody: ExprIR
  readonly pageSize: number | { readonly expr: ExprIR }
  readonly columns: readonly TableColumnPayload[] | { readonly parts: readonly ColumnPart[] }
  readonly rowId?: TableOption
  readonly filterFn?: TableOption
  /** A column id can be asked for that `columns` does not have: the engine then reads the row's field of that name. */
  readonly isOpen?: true
}

/** Whether a `filterFn` takes the columns, its third parameter. A function whose parameters nobody knows gets what it takes. */
export const takesColumns = (filterFn: TableOption | undefined): boolean => filterFn !== undefined && 'fn' in filterFn && (filterFn.fn.kind !== 'arrow' || filterFn.fn.params.length > 2)

/** What the source says, asked for one component. */
interface Source {
  /** The value that an expression stands for, see `ParseRefinementTarget.valueOf`. */
  readonly read: (e: ExprIR, bound?: readonly string[]) => ExprIR
  /** A function of the file as an arrow. */
  readonly arrow: (e: ExprIR) => ExprIR
  /** Stops the build, at the place it is about. */
  readonly refuse: (at: ExprIR, why: string) => never
}

const OPTIONS = ['data', 'columns', 'pageSize', 'rowId', 'filterFn'] as const
type Option = (typeof OPTIONS)[number]

const isNothing = (e: ExprIR | undefined): boolean => e === undefined || (e.kind === 'identifier' && e.name === 'undefined') || (e.kind === 'literal' && e.undefined === true)
const isAbsent = (e: ExprIR): boolean => isNothing(e) || (e.kind === 'literal' && (e.value === null || e.value === false))

/** The value of `option` in the options, which can be a choice between two objects. */
function pick(options: ExprIR, option: Option): ExprIR | undefined {
  if (options.kind === 'object') return options.fields.findLast((f) => f.name === option)?.value
  if (options.kind !== 'ternary') return undefined
  const then = pick(options.then, option)
  const otherwise = pick(options.otherwise, option)
  if (JSON.stringify(then) === JSON.stringify(otherwise)) return then
  const nothing: ExprIR = option === 'pageSize' ? { kind: 'literal', value: 0 } : { kind: 'array', elements: [] }

  // oxlint-disable-next-line unicorn/no-thenable -- the compiler's own node of a ternary
  return { kind: 'ternary', cond: options.cond, then: then ?? nothing, otherwise: otherwise ?? nothing }
}

/** The names of the options, whatever branch gives them. */
const optionNames = (options: ExprIR): readonly string[] =>
  options.kind === 'object' ? options.fields.map((f) => f.name) : options.kind === 'ternary' ? [...optionNames(options.then), ...optionNames(options.otherwise)] : []

/** Whether the options are an object, or a choice between objects. */
const isObject = (options: ExprIR): boolean =>
  options.kind === 'object' ? options.spreads === undefined : options.kind === 'ternary' && isObject(options.then) && isObject(options.otherwise)

/** What a condition inside each option looks like. */
const CONDITION_INSIDE = {
  accessor: '(row) => (isShort ? row.code : row.name)',
  rowId: '(row) => (isShort ? row.code : row.name)',
  filterFn: '(row, query) => (isExact ? row.name === query : row.name.includes(query))',
  data: '() => (isShort ? props.few : props.all)',
} as const

/** Stops the build for a function that a condition around it chooses: the engine keeps one function for the option. */
function checkOneFunction(known: ExprIR, at: ExprIR, name: keyof typeof CONDITION_INSIDE, { refuse }: Source): void {
  if (known.kind === 'ternary' || (known.kind === 'logical' && known.op === '&&')) refuse(at, `a condition chooses \`${name}\`. Give it one function and write the condition inside: \`${name}: ${CONDITION_INSIDE[name]}\``)
}

/** `value` as a function that the engine calls with up to `max` values. */
function functionOption(value: ExprIR, name: 'accessor' | 'rowId' | 'filterFn', max: number, source: Source, bound: readonly string[] = []): TableOption | undefined {
  const given = source.read(value, bound)
  if (isNothing(given)) return undefined
  checkOneFunction(given, value, name, source)
  // Its third parameter has a type of the runtime, which a function of the file cannot name.
  const written = max > 2 && given.kind !== 'arrow' ? source.arrow(value) : given
  const known = written.kind === 'arrow' && (given.kind === 'arrow' || written.params.length > 2) ? written : given
  if (known.kind !== 'arrow') {
    if (known.kind === 'literal' || known.kind === 'object' || known.kind === 'array' || known.kind === 'template') source.refuse(value, `\`${name}\` is not a function`)

    return { fn: value }
  }
  if (known.params.length > max) source.refuse(value, `\`${name}\` is called with ${max === 1 ? 'one value' : `${max} values`}, and this function takes ${known.params.length}`)

  return known.stmts === undefined && known.params.length <= 2 ? { params: known.params, body: known.body } : { fn: known }
}

/** The columns that `list` gives, as parts. */
function columnParts(list: ExprIR, source: Source, bound: readonly string[] = []): readonly ColumnPart[] {
  const parts = (e: ExprIR, names = bound): readonly ColumnPart[] => columnParts(e, source, names)
  const { read, refuse } = source
  const known = read(list, bound)
  if (isNothing(known)) return []
  if (known.kind === 'array') return known.elements.flatMap((e) => (e.kind === 'spread' ? parts(e.argument) : column(e, source, bound)))
  if (known.kind === 'ternary') return [{ kind: 'when', cond: known.cond, columns: parts(known.then), otherwise: parts(known.otherwise) }]
  if (known.kind === 'call' && known.callee.kind === 'arrow') return [{ kind: 'with', names: known.callee.params, values: known.args, columns: parts(known.callee.body, [...bound, ...known.callee.params]) }]

  return methodParts(known, source, bound) ?? refuse(list, '`columns` is not a list that the source gives: write the columns, or give them with `map` over a list of your own')
}

/** The columns that a method of a list gives (`ids.map((id) => ({ id }))`), as parts. */
function methodParts(call: ExprIR, source: Source, bound: readonly string[]): readonly ColumnPart[] | undefined {
  if (call.kind !== 'call' || call.callee.kind !== 'member') return undefined
  const { object, property } = call.callee
  const [given] = call.args
  if (property === 'filter' && given?.kind === 'identifier' && given.name === 'Boolean') return columnParts(object, source, bound)
  if (property === 'concat') return [object, ...call.args].flatMap((e) => columnParts(e, source, bound))
  const each = property === 'map' && given !== undefined ? source.read(given, bound) : undefined
  if (each?.kind !== 'arrow') return undefined
  const made = each.stmts === undefined ? each.body : returnedValue(each.stmts)

  return made === undefined ? undefined : [{ kind: 'each', list: object, params: each.params, columns: column(made, source, [...bound, ...each.params]) }]
}

/** One entry of a list of columns. */
function column(entry: ExprIR, source: Source, bound: readonly string[]): readonly ColumnPart[] {
  const { read, refuse } = source
  const known = read(entry, bound)
  // `isAdmin && { id: 'email' }` in a list that ends with `.filter(Boolean)`.
  if (isAbsent(known)) return []
  if (known.kind === 'logical' && known.op === '&&') return [{ kind: 'when', cond: known.left, columns: column(known.right, source, bound), otherwise: [] }]
  if (known.kind === 'ternary') return [{ kind: 'when', cond: known.cond, columns: column(known.then, source, bound), otherwise: column(known.otherwise, source, bound) }]
  if (known.kind === 'call' && known.callee.kind === 'arrow') {
    const { params, body } = known.callee

    return [{ kind: 'with', names: params, values: known.args, columns: column(body, source, [...bound, ...params]) }]
  }
  if (known.kind !== 'object' || known.spreads !== undefined) return refuse(entry, 'a column is not an object that the source gives: write `{ id, accessor }`')
  const field = (name: string): ExprIR | undefined => known.fields.findLast((f) => f.name === name)?.value
  const id = field('id')
  if (id === undefined) return refuse(entry, 'a column has no `id`')
  const accessor = field('accessor')
  const option = accessor === undefined ? undefined : functionOption(accessor, 'accessor', 1, source, bound)

  return [{ kind: 'column', id: read(id, bound), ...(option === undefined ? {} : { accessor: option }) }]
}

/** The parts as plain columns, when the source gives every one of them. */
function plainColumns(parts: readonly ColumnPart[]): readonly TableColumnPayload[] | undefined {
  const columns = parts.flatMap((p) =>
    p.kind === 'column' && p.id.kind === 'literal' && typeof p.id.value === 'string' ? [{ id: p.id.value, ...(p.accessor === undefined ? {} : { accessor: p.accessor }) }] : [],
  )

  return columns.length === parts.length ? columns : undefined
}

/** The rows, as the expression that the engine reads each time. */
function dataBody(data: ExprIR, source: Source): ExprIR {
  const { read, refuse } = source
  const known = read(data)
  checkOneFunction(known, data, 'data', source)
  if (known.kind === 'array' || known.kind === 'object' || known.kind === 'literal') return refuse(data, '`data` is a value: write a function that gives the rows, `data: () => rows()`')
  if (known.kind !== 'arrow') return { kind: 'call', callee: data, args: [] }

  return known.stmts === undefined ? known.body : { kind: 'call', callee: known, args: [] }
}

const isPageSize = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0

/** Whether the component can ask `table` for a column that is not among `ids`. */
function asksForOthers(root: unknown, table: string, ids: ReadonlySet<string>): boolean {
  if (root === null || typeof root !== 'object') return false
  const e = root as ExprIR
  // The table itself given away: whoever has it can ask for any column.
  if (e.kind === 'identifier') return e.name === table
  if (e.kind === 'call' && e.callee.kind === 'member' && e.callee.object.kind === 'identifier' && e.callee.object.name === table) {
    const [id] = e.args
    if (e.callee.property === 'toggleSort' && !(id?.kind === 'literal' && ids.has(id.value as string))) return true

    return e.args.some((a) => asksForOthers(a, table, ids))
  }
  if (e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === table) return e.property === 'toggleSort'

  return Object.values(root).some((child) => asksForOthers(child, table, ids))
}

function readOptions(name: string, given: ExprIR, component: ComponentIR, source: Source): TablePayload {
  const { read, refuse }: Source = source
  const options = read(given)
  if (!isObject(options)) refuse(given, 'its options are not an object that the source gives: write the object here. What it spreads, and a function that returns it, may not depend on a value of the running app')
  const unknown = optionNames(options).find((n) => !(OPTIONS as readonly string[]).includes(n))
  if (unknown !== undefined) refuse(given, `\`${unknown}\` is not an option of a table (${OPTIONS.map((o) => `\`${o}\``).join(', ')})`)
  const data = pick(options, 'data')
  if (data === undefined) return refuse(given, 'it has no `data`')
  const size = pick(options, 'pageSize')
  const pageSize = size === undefined ? undefined : read(size)
  const list = pick(options, 'columns')
  const parts = list === undefined ? [] : columnParts(list, source)
  const columns = plainColumns(parts)
  const callback = (option: 'rowId' | 'filterFn', max: number): Partial<Record<typeof option, TableOption>> => {
    const value = pick(options, option)
    const fn = value === undefined ? undefined : functionOption(value, option, max, source)

    return fn === undefined ? {} : { [option]: fn }
  }
  const ids = new Set(columns?.map((c) => c.id))
  const isOpen = columns === undefined || asksForOthers([component.returnExpr, component.decls.filter((d) => !('name' in d && d.name === name))], name, ids)
  const isWhole = pageSize?.kind === 'literal' && isPageSize(pageSize.value)

  return {
    dataBody: dataBody(data, source),
    pageSize: pageSize === undefined || isNothing(pageSize) ? 0 : isWhole ? (pageSize.value as number) : { expr: pageSize },
    columns: columns ?? { parts },
    ...callback('rowId', 2),
    ...callback('filterFn', 3),
    ...(isOpen ? { isOpen: true } : {}),
  }
}

/** The column that a `filterFn` with a third parameter gets, so that the compiler knows its fields. */
function addFilterColumn(structs: StructIR[]): void {
  if (structs.some((s) => s.name === FILTER_COLUMN)) return
  const string: TypeIR = { kind: 'string' }
  const accessor: TypeIR = { kind: 'function', params: [{ type: { kind: 'unknown' } }], returnType: { kind: 'union', branches: [string, { kind: 'null' }] } }
  structs.push({
    name: FILTER_COLUMN,
    external: true,
    fields: [
      { name: 'id', type: string },
      { name: 'accessor', type: { kind: 'union', branches: [accessor, { kind: 'undefined' }] } },
    ],
  })
}

/** Reads the options of each table of the file, once the file's constants and functions are known. */
export const readTableOptions: ParseRefinement = ({ components, structs, valueOf, arrowOf, placeOf }) => {
  for (const component of components) {
    component.decls.forEach((d, i) => {
      if (d.kind !== 'ext' || d.plugin !== TABLE_PLUGIN_NAME || d.type !== TABLE_TYPE) return
      const { options } = d.payload as unknown as { options: ExprIR }
      const source: Source = {
        read: (e, bound) => valueOf(e, component, bound),
        arrow: (e) => arrowOf(e, component),
        refuse: (at, why) => {
          throw new Error(`[Pyreon] ${placeOf(at, options)}: createTableState \`${d.name}\`: ${why}. The options are read when the app is built for iOS and Android.`)
        },
      }
      const payload = readOptions(d.name, options, component, source)
      component.decls[i] = { ...d, payload: payload as never }
      if (takesColumns(payload.filterFn)) addFilterColumn(structs)
    })
  }
}
