import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { signal } from '../../../../core/reactivity/src/index'
import { createTableState } from '../../../../fundamentals/table/src/state'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * `createTableState`'s options give the web's rows on both targets, proven by RUNNING the emitted declaration against
 * the shipped `PyreonTableState` engines.
 *
 * An option that is left out changes what the table sorts, filters and selects by, so each one either lowers, wherever
 * the source gives it, or stops the build.
 *
 * Honest limit: the Kotlin arm runs against the stub `mutableStateOf` (a plain mutable box), as
 * `store-model-emit-executes.test.ts` does, and the Swift arm runs the statements of `body` by themselves. That proves
 * the values; it does not prove that the view is drawn again.
 */

// The ONE options literal, used by the web arm (transpiled) and by the compiled component. `name` is sorted by an
// accessor that reads ANOTHER field, in the opposite order of `row.name`, so ignoring it shows.
const OPTIONS = `{
    data: () => rows(),
    columns: [
      { id: 'name', accessor: (r: Row) => r.code },
      { id: 'score' },
      { id: 'weight', accessor: (r: Row) => r.name.length + r.score },
      { id: 'note' },
    ],
    pageSize: PAGE,
    rowId: (r: Row, i: number) => String(r.id) + ':' + String(i),
    filterFn: (r: Row, q: string) => r.code.startsWith(q),
  }`

const ROWS = `[
    { id: 10, name: 'a', code: 'zeta', score: 1.5, note: null },
    { id: 20, name: 'bb', code: 'yak', score: 3, note: 'x' },
    { id: 30, name: 'c', code: 'zebra', score: 0.5, note: 'a' },
    { id: 40, name: 'dddd', code: 'alpha', score: 2, note: null },
    { id: 50, name: 'e', code: 'zulu', score: 9, note: 'm' },
  ]`

const SRC = `
import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Stack, Text, For } from '@pyreon/primitives'
type Row = { id: number; name: string; code: string; score: number; note: string | null }
const PAGE = 2
export function T() {
  const rows = signal<Row[]>(${ROWS})
  const t = createTableState(${OPTIONS})
  return (<Stack><For each={t.rows()}>{(u) => <Text>{u.name}</Text>}</For></Stack>)
}
`

/** One step every arm runs; each prints `ids|filteredCount|pageCount`. `set` gives the props other values. */
type Step = readonly ['sort', string] | readonly ['page', number] | readonly ['filter', string] | readonly ['set', Record<string, Prop>]

/** `undefined` is a text that is not given. */
type Prop = string | number | boolean | readonly string[] | undefined

interface Scenario {
  /** The component source handed to the compiler. */
  src: string
  rows: string
  options: string
  /** The module-scope names the options read, with their values (for the web arm). */
  consts: Record<string, unknown>
  steps: readonly Step[]
  /** Also select the first row and print its id, the selection and `isSelected`. */
  selection: boolean
  /** The props that the component starts with. */
  props?: Record<string, Prop>
  /** Module-scope code that the options read. */
  pre?: string
}

const MAIN: Scenario = {
  src: SRC,
  rows: ROWS,
  options: OPTIONS,
  consts: { PAGE: 2 },
  steps: [['sort', 'name'], ['sort', 'name'], ['sort', 'weight'], ['page', 1], ['sort', 'note'], ['page', 0], ['filter', 'z']],
  selection: true,
}

// Every kind of value a cell can hold besides a plain string or number: a nullable boolean field, an optional boolean
// through an accessor, an array, a `??` whose two sides are a number and a string, a conditional, an array with absent
// elements, and an object. The DEFAULT filter runs (no `filterFn`), so each cell's text is what is matched.
const CELL_ROWS = `[
    { id: 1, active: true, flag: true, tags: ['b', 'a'], bonus: 2, marks: [1, null, 2], at: { x: 1 } },
    { id: 2, active: null, tags: [], bonus: null, marks: [], at: { x: 2 } },
    { id: 3, active: false, flag: false, tags: ['a'], bonus: 10, marks: [null], at: { x: 3 } },
    { id: 4, active: null, flag: true, tags: ['a', 'b', 'c'], bonus: null, marks: [3], at: { x: 4 } },
  ]`

const CELL_OPTIONS = `{
    data: () => rows(),
    columns: [
      { id: 'active' },
      { id: 'flag', accessor: (r: Cell) => r.flag },
      { id: 'tags', accessor: (r: Cell) => r.tags },
      { id: 'label', accessor: (r: Cell) => r.bonus ?? '-' },
      { id: 'kind', accessor: (r: Cell) => (r.active === true ? 'on' : r.bonus) },
      { id: 'marks' },
      { id: 'at' },
    ],
    pageSize: PAGE,
  }`

const CELLS: Scenario = {
  src: `
import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Stack, Text, For } from '@pyreon/primitives'
type Pt = { x: number }
type Cell = { id: number; active: boolean | null; flag?: boolean; tags: string[]; bonus: number | null; marks: (number | null)[]; at: Pt }
const PAGE = 10
export function T() {
  const rows = signal<Cell[]>(${CELL_ROWS})
  const t = createTableState(${CELL_OPTIONS})
  return (<Stack><For each={t.rows()}>{(u) => <Text>{String(u.id)}</Text>}</For></Stack>)
}
`,
  rows: CELL_ROWS,
  options: CELL_OPTIONS,
  consts: { PAGE: 10 },
  steps: [
    ['sort', 'active'], ['sort', 'active'], ['sort', 'flag'], ['sort', 'tags'], ['sort', 'tags'], ['sort', 'label'], ['sort', 'label'],
    ['sort', 'kind'], ['sort', 'marks'], ['sort', 'at'],
    ['filter', 'l'], ['filter', 'tr'], ['filter', 'nu'], ['filter', 'opt'], ['filter', 'a,b'], ['filter', '-'], ['filter', ',,2'], ['filter', 'object'], ['filter', '10'],
  ],
  selection: false,
}

interface AnyRow {
  id: number
}

function web(sc: Scenario): string[] {
  // `const __v = …; return __v`: a bare `return (…)` would return the transpiler's `"use strict"` prologue instead.
  const value = (text: string, names: string[], args: unknown[]): unknown =>
    new Function(...names, `${ts.transpileModule(`${sc.pre ?? ''}\nconst __v = ${text}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}\nreturn __v`)(...args)
  const data = value(sc.rows, [], []) as AnyRow[]
  const signals = new Map(Object.entries(sc.props ?? {}).map(([name, start]) => [name, signal(start)]))
  const props = Object.defineProperties({}, Object.fromEntries([...signals].map(([name, prop]) => [name, { get: () => prop() }])))
  const options = value(sc.options, ['rows', 'props', ...Object.keys(sc.consts)], [() => data, props, ...Object.values(sc.consts)]) as Parameters<typeof createTableState<AnyRow>>[0]
  const t = createTableState<AnyRow>(options)
  const line = (): string => `${t.rows().map((r) => String(r.id)).join(',')}|${t.filteredCount()}|${t.pageCount()}`
  const out: string[] = [line()]
  for (const [op, arg] of sc.steps) {
    if (op === 'sort') t.toggleSort(arg)
    else if (op === 'page') t.setPage(arg)
    else if (op === 'set') for (const [name, next] of Object.entries(arg)) signals.get(name)!.set(next)
    else t.setFilter(arg)
    out.push(line())
  }
  if (sc.selection) {
    const first = t.rows()[0]!
    t.toggleSelected(t.rowId(first, 0))
    out.push(`${t.rowId(first, 0)}|${t.selectedIds().join(',')}|${t.isSelected(t.rowId(first, 0))}`)
  }

  return out
}

const TABLE = join(__dirname, '../../../../fundamentals/table/native')
const RUNTIME_SWIFT = join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime')
const RUNTIME_KOTLIN = join(__dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime')

/**
 * The lines of an emit above the component, plus the component's `rows` and `t` declarations rewritten by `local`, and
 * the SwiftUI statement that gives the table its rows, or all its options.
 */
function pieces(code: string, component: RegExp, local: (line: string) => string): { head: string; rows: string; table: string; follow: string } {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => component.test(l))
  const decl = (name: string): string => local(whole(lines.slice(lines.findIndex((l, i) => i > at && new RegExp(`\\b${name}\\b.*=`).test(l))).join('\n').trim()))
  const follow = ['let _ = t.follow(', 't.setData {'].map((start) => code.indexOf(start)).find((i) => i !== -1)

  return {
    // A constant of the file that a name hides in the component has an alias, which stands at the end of the file.
    head: [...lines.slice(0, at).filter((l) => !l.startsWith('import ')), ...lines.slice(at).filter((l) => l.startsWith('private let '))].join('\n'),
    rows: decl('rows'),
    table: decl('t'),
    follow: follow === undefined ? '' : whole(code.slice(follow)),
  }
}

/** The statement that `code` starts with: to the end of its line, or of the line that closes its last bracket. */
function whole(code: string): string {
  let depth = 0
  for (const [i, c] of [...code].entries()) {
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    if (depth < 0 || (depth === 0 && c === '\n')) return code.slice(0, i).trim()
  }

  return code
}

/** A prop's value in the native language. */
const literal = (value: Prop, list: (items: string) => string): string => (Array.isArray(value) ? list(value.map((v) => JSON.stringify(v)).join(', ')) : JSON.stringify(value))

/** The props of a scenario as variables of one target. */
const variables = ({ props = {} }: Scenario, list: (items: string) => string, absent: string): string =>
  Object.entries(props).map(([name, value]) => (value === undefined ? `var ${name}: String? = ${absent}` : `var ${name} = ${literal(value, list)}`)).join('\n')

/** The steps as statements of one target. A new value of a prop runs the component again, `run`, as both frameworks do. */
function script(sc: Scenario, list: (items: string) => string, print: string): string {
  const call = (step: Step): string => {
    const [op, arg] = step
    if (op === 'set') return [...Object.entries(arg).map(([name, value]) => `${name} = ${literal(value, list)}`), 'run()'].join('; ')

    return op === 'sort' ? `t.toggleSort("${arg}")` : op === 'page' ? `t.setPage(${arg})` : `t.setFilter("${arg}")`
  }

  return sc.steps.map((step) => `${call(step)}; ${print}`).join('\n')
}

/** The engine as the app compiles it, in one module with the functions of the base runtime that it calls. */
const swiftEngine = (): string => readFileSync(join(TABLE, 'swift/PyreonTableState.swift'), 'utf8').replace(/^import PyreonRuntime$/m, '')

function swift(sc: Scenario): string[] {
  const { code } = transform(sc.src, { target: 'swift' })
  const { head, rows, table, follow } = pieces(code!, /^struct T: View/, (l) => l.replace(/^@State private var/, 'var'))
  const list = (items: string): string => `[${items}]`
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-swift-'))
  try {
    const steps = script(sc, list, 'print(line())')
    const selection = sc.selection
      ? `let first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
print("\\(t.rowId(first, 0))|\\(t.selectedIds().joined(separator: ","))|\\(t.isSelected(t.rowId(first, 0)))")`
      : ''
    const main = `import Foundation
${head}
if #available(macOS 14.0, *) {
${variables(sc, list, 'nil')}
${rows}
${table}
func run() { ${follow} }
run()
func line() -> String { t.rows().map { String($0.id) }.joined(separator: ",") + "|\\(t.filteredCount())|\\(t.pageCount())" }
print(line())
${steps}
${selection}
} else { print("HOST-TOO-OLD") }
`
    writeFileSync(join(dir, 'main.swift'), main)
    writeFileSync(join(dir, 'PyreonTableState.swift'), swiftEngine())
    const runtime = ['PyreonNumber.swift', 'PyreonDate.swift', 'PyreonSlice.swift'].map((name) => join(RUNTIME_SWIFT, name))
    try {
      execFileSync('swiftc', ['-o', join(dir, 'run'), join(dir, 'PyreonTableState.swift'), ...runtime, join(dir, 'main.swift')], { stdio: 'pipe' })
    } catch (e) {
      throw new Error(`the Swift table emit does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`, { cause: e })
    }

    return execFileSync(join(dir, 'run'), { encoding: 'utf8' }).trim().split('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A runtime Kotlin file as text that can sit in one file with the stubs. */
const kotlinSource = (path: string): string =>
  readFileSync(path, 'utf8')
    .replace(/^package .*$/m, '')
    .replace(/^import .*$/gm, '')

function kotlin(sc: Scenario): string[] {
  const { code } = transform(sc.src, { target: 'kotlin' })
  const { head, rows, table } = pieces(code!, /^@Composable$/, (l) => l)
  const list = (items: string): string => `listOf(${items})`
  // `remember` keeps the first table; each run of the composable is the statement again.
  const [made, follow] = table.split(' }.follow(')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-kotlin-'))
  try {
    const steps = script(sc, list, 'println(line())')
    const selection = sc.selection
      ? `val first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
println("\${t.rowId(first, 0)}|\${t.selectedIds().joinToString(",")}|\${t.isSelected(t.rowId(first, 0))}")`
      : ''
    // The stubs' functions give a fixed value (they exist to type-check). A cell shows what the SHIPPED ones give, so
    // their files are compiled beside this one in their own package, and an explicit import outranks the stub.
    const main = `import com.pyreon.runtime.pyreonAdd
import com.pyreon.runtime.pyreonDateFrom
import com.pyreon.runtime.pyreonDateText
import com.pyreon.runtime.pyreonMul
import com.pyreon.runtime.pyreonNeg
import com.pyreon.runtime.pyreonNumberString
import com.pyreon.runtime.pyreonOptionalText
import com.pyreon.runtime.pyreonSlice
import com.pyreon.runtime.pyreonSplit
import com.pyreon.runtime.pyreonSub
${KOTLIN_COMPOSE_STUBS}
${kotlinSource(join(TABLE, 'kotlin/com/pyreon/runtime/PyreonTableState.kt'))}
${head.replace(/^@Serializable\n/gm, '')}
fun main() {
${variables(sc, list, 'null')}
${rows}
${made}${follow === undefined ? '' : ' }'}
fun run() { ${follow === undefined ? '' : `t.follow(${follow}`} }
run()
fun line(): String = t.rows().joinToString(",") { it.id.toString() } + "|\${t.filteredCount()}|\${t.pageCount()}"
println(line())
${steps}
${selection}
}
`
    writeFileSync(join(dir, 'main.kt'), main)
    try {
      execFileSync('kotlinc', ['-nowarn', ...['PyreonNumber.kt', 'PyreonDate.kt', 'PyreonSlice.kt'].map((name) => join(RUNTIME_KOTLIN, name)), join(dir, 'main.kt'), '-include-runtime', '-d', join(dir, 'p.jar')], { stdio: 'pipe' })
    } catch (e) {
      throw new Error(`the Kotlin table emit does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`, { cause: e })
    }

    return execFileSync(jvmPath()!, ['-cp', join(dir, 'p.jar'), 'MainKt'], { encoding: 'utf8' }).trim().split('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('createTableState options — the same rows as the web, by execution', () => {
  const expected = web(MAIN)

  it('the web reference exercises every option (the fixture is not vacuous)', () => {
    // Sorted by the accessor (`code`), not by `row.name`: alpha, yak, zebra, zeta, zulu → first page 40,20.
    expect(expected[1]).toMatch(/^40,20\|/)
    // `filterFn` is a prefix match on `code` (3 rows), where the default filter would match 'z' nowhere in these columns' text but `code`.
    expect(expected[7]).toMatch(/\|3\|2$/)
    // `rowId` reads the row's id and the index.
    expect(expected[8]).toMatch(/^\d+:0\|\d+:0\|true$/)
  })

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('Swift', { timeout: 300_000 }, () => {
    expect(swift(MAIN)).toEqual(expected)
  })

  it.runIf(isKotlincAvailable() && jvmPath() !== undefined)('Kotlin', { timeout: 300_000 }, () => {
    expect(kotlin(MAIN)).toEqual(expected)
  })
})

describe('createTableState cells — every kind of value sorts and filters as on the web', () => {
  const expected = web(CELLS)
  const after = (step: Step): string => expected[CELLS.steps.findIndex((s) => s[0] === step[0] && s[1] === step[1]) + 1]!

  it('the web reference tells the kinds apart (the fixture is not vacuous)', () => {
    // An absent boolean is an EMPTY cell: it sorts first and its text is not `null`, so `nu` matches nothing.
    expect(after(['sort', 'active'])).toMatch(/^2,4,3,1\|/)
    expect(after(['filter', 'nu'])).toBe('|0|1')
    expect(after(['filter', 'opt'])).toBe('|0|1')
    // `false` holds an `l`; `true` does not.
    expect(after(['filter', 'l'])).toMatch(/\|1\|1$/)
    // An array's text is its elements joined by `,` (not `["a", "b"]`), and an absent element is empty.
    expect(after(['filter', 'a,b'])).toMatch(/\|1\|1$/)
    expect(after(['filter', ',,2'])).toMatch(/\|1\|1$/)
    // An object's text is `[object Object]`.
    expect(after(['filter', 'object'])).toMatch(/\|4\|1$/)
  })

  it('nothing is warned', () => {
    expect(transform(CELLS.src, { target: 'swift' }).warnings).toEqual([])
    expect(transform(CELLS.src, { target: 'kotlin' }).warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('Swift', { timeout: 300_000 }, () => {
    expect(swift(CELLS)).toEqual(expected)
  })

  it.runIf(isKotlincAvailable() && jvmPath() !== undefined)('Kotlin', { timeout: 300_000 }, () => {
    expect(kotlin(CELLS)).toEqual(expected)
  })
})

// A string-literal union is an enum natively and the string itself on the web. Its members are spelled so a native
// case NAME (`low1`, `high2`) differs from the string, in order and in text: `mid` sorts last by string and first by
// declaration, and `h-2` matches a string but no case name.
const ENUM_ROWS = `[
    { id: 1, level: 'low-1', tier: 'b-2' },
    { id: 2, level: 'high-2', tier: 'a-1' },
    { id: 3, level: 'mid', tier: 'b-2' },
    { id: 4, level: 'high-2', tier: 'c-3' },
  ]`

const ENUM_OPTIONS = `{
    data: () => rows(),
    columns: [{ id: 'level' }, { id: 'tier', accessor: (r: Item) => r.tier }],
    pageSize: PAGE,
  }`

const ENUMS: Scenario = {
  src: `
import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Stack, Text, For } from '@pyreon/primitives'
type Level = 'mid' | 'low-1' | 'high-2'
type Tier = 'c-3' | 'b-2' | 'a-1'
type Item = { id: number; level: Level; tier: Tier }
const PAGE = 10
export function T() {
  const rows = signal<Item[]>(${ENUM_ROWS})
  const t = createTableState(${ENUM_OPTIONS})
  return (<Stack><For each={t.rows()}>{(u) => <Text>{String(u.id)}</Text>}</For></Stack>)
}
`,
  rows: ENUM_ROWS,
  options: ENUM_OPTIONS,
  consts: { PAGE: 10 },
  steps: [['sort', 'level'], ['sort', 'tier'], ['sort', 'tier'], ['filter', 'h-2'], ['filter', 'a-1'], ['filter', 'high2'], ['filter', '-']],
  selection: false,
}

describe('createTableState cells — a string union is its string, not the native case name', () => {
  const expected = web(ENUMS)

  it('the web reference tells the string from a case name (the fixture is not vacuous)', () => {
    // By string: high-2, high-2, low-1, mid. By declaration order it would start with `mid` (3).
    expect(expected[1]).toBe('2,4,1,3|4|1')
    // Still sorted by `tier`, descending (c-3 before a-1).
    expect(expected[4]).toBe('4,2|2|1')
    // `high2` is a case name on both targets and no string.
    expect(expected[6]).toBe('|0|1')
  })

  it('nothing is warned', () => {
    expect(transform(ENUMS.src, { target: 'swift' }).warnings).toEqual([])
    expect(transform(ENUMS.src, { target: 'kotlin' }).warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('Swift', { timeout: 300_000 }, () => {
    expect(swift(ENUMS)).toEqual(expected)
  })

  it.runIf(isKotlincAvailable() && jvmPath() !== undefined)('Kotlin', { timeout: 300_000 }, () => {
    expect(kotlin(ENUMS)).toEqual(expected)
  })
})

/** A scenario over one table of `ITEMS`, whose options are written as `options` and read `pre` and `props`. */
function scenario(options: string, steps: readonly Step[], more: { pre?: string; body?: string; props?: Record<string, Prop>; params?: string; selection?: boolean; use?: string; beside?: string } = {}): Scenario {
  const { pre = '', body = '', props, params = '', selection = false, use = '', beside = '' } = more

  return {
    src: `
import { signal } from '@pyreon/reactivity'
import { createTableState, type TableColumn } from '@pyreon/table'
import { Button, Stack, Text, For } from '@pyreon/primitives'
type Item = { id: number; name: string; code: string; score: number; at: Date; size: string | number; note?: string }
${pre}
export function T(${params}) {
  const rows = signal<Item[]>(${ITEMS})
  ${body}
  const t = createTableState(${options})
  return (<Stack>${use}<For each={t.rows()}>{(u) => <Text>{String(u.id)}</Text>}</For></Stack>)
}
${beside}
`,
    rows: ITEMS,
    options,
    consts: {},
    steps,
    selection,
    pre: `type Item = any; type TableColumn<T> = any\n${pre}\n${body}`,
    ...(props === undefined ? {} : { props }),
  }
}

const ASKS_COLUMNS = `(r: Item, query: string, columns: readonly TableColumn<Item>[]): boolean => columns.length === 3 && columns.some((c) => c.id !== 'name' && String(c.accessor?.(r) ?? '').includes(query))`

// A Wednesday, a Friday, a Monday and a Thursday, so that the text of a date orders them otherwise than their time.
const ITEMS = `[
    { id: 1, name: 'Ada', code: 'zulu', score: 9, at: new Date('2026-01-07T10:00:00Z'), size: 10, note: 'x' },
    { id: 2, name: 'Linus', code: 'yak', score: 100, at: new Date('2026-01-02T10:00:00Z'), size: 'large' },
    { id: 3, name: 'grace', code: 'alpha', score: 20, at: new Date('2027-01-04T10:00:00Z'), size: 9 },
    { id: 4, name: 'alan', code: 'mike', score: 20, at: new Date('2026-12-31T10:00:00Z'), size: 'XL', note: 'a' },
  ]`

/** Each a table whose options the source gives in another way than inline. */
const SHAPES: Record<string, Scenario> = {
  'constants, spreads, functions of the file and statements': scenario(
    `{
    ...BASE,
    data: function () { const all = rows(); return all.filter((r) => r.score > 0) },
    columns: [NAME, ...MORE, column('weight', (r) => r.score + r.name.length)],
    [ROW_ID]: idOf,
    filterFn: matches,
  }`,
    [['sort', 'name'], ['sort', 'name'], ['page', 1], ['sort', 'note'], ['sort', 'weight'], ['page', 0], ['filter', 'A'], ['filter', 'lin']],
    {
      selection: true,
      pre: `
const BASE = { pageSize: 2 }
const ROW_ID = 'rowId'
function byCode(r: Item) { const text = r.code; return text.toUpperCase() }
const NAME: TableColumn<Item> = { id: 'name', accessor: byCode }
const MORE = [{ id: 'note', accessor: (r: Item) => { if (r.note === undefined) return 'none'; return r.note } }]
const column = (id: string, accessor: (r: Item) => unknown) => ({ id, accessor })
function idOf(r: Item, index: number): string { return String(r.id) + ':' + String(index) }
const matches = (r: Item, query: string) => r.name.toLowerCase().includes(query.toLowerCase())`,
    },
  ),
  'functions that read the props': scenario(
    `{
    data: () => rows().filter((r) => r.score >= props.least),
    columns: [{ id: 'name', accessor: (r) => (props.byCode ? r.code : r.name) }, { id: 'score' }],
    pageSize: props.size,
    filterFn: (r, query) => (props.prefix + r.name).toLowerCase().startsWith(query),
  }`,
    [['sort', 'name'], ['set', { byCode: true }], ['set', { least: 20 }], ['filter', 'li'], ['set', { prefix: 'li' }], ['filter', ''], ['set', { size: 1 }], ['set', { least: 1, byCode: false }]],
    { params: 'props: { least: number; byCode: boolean; size: number; prefix: string }', props: { least: 1, byCode: false, size: 3, prefix: '' } },
  ),
  'columns that only the running app knows': scenario(
    `{ data: () => rows(), columns: [...props.ids.map((id) => ({ id })), ...columnsFor(props.isAdmin), props.isAdmin && { id: 'code' }].filter(Boolean) }`,
    [['sort', 'name'], ['sort', 'score'], ['sort', 'weight'], ['sort', 'code'], ['filter', 'mike'], ['filter', '103'], ['filter', 'ada'], ['set', { ids: ['code'], isAdmin: false }], ['filter', 'zulu']],
    {
      pre: `
function columnsFor(isAdmin: boolean): TableColumn<Item>[] {
  const base = [{ id: 'weight', accessor: (r: Item) => r.score + 3 }]
  if (isAdmin) return [...base, { id: 'note' }]
  return base
}`,
      params: 'props: { ids: string[]; isAdmin: boolean }',
      props: { ids: ['name', 'score'], isAdmin: true },
    },
  ),
  'a function whose parameters have the names of other props': scenario(
    `{ data: () => rows(), columns: columnsOf(props.last, props.first) }`,
    [['sort', 'x'], ['sort', 'y'], ['sort', 'y'], ['filter', 'ada'], ['filter', '100']],
    {
      pre: `const columnsOf = (first: string, last: string) => [{ id: first, accessor: (r: Item) => r.name }, { id: last, accessor: (r: Item) => r.score }]`,
      params: 'props: { first: string; last: string }',
      props: { first: 'x', last: 'y' },
    },
  ),
  'functions given to a function of the file that has other things of their names': scenario(
    `{ data: () => rows(), columns: [...props.ids.map((id) => column((r) => (r.name === id ? 'a' : 'b'), 'c' + id)), column((r) => (r.score === id ? 'a' : r.name), 'own'), twice((r) => r.code, 'd')] }`,
    [['sort', 'cgrace'], ['sort', 'cgrace'], ['sort', 'calan'], ['sort', 'own'], ['sort', 'd2'], ['filter', 'mike']],
    {
      pre: `
const id = 100
const column = (pick: (r: Item) => string, id: string) => ({ id, accessor: pick })
const twice = (pick: (r: Item) => string, id: string) => ({ id: id + '2', accessor: pick })`,
      params: 'props: { ids: string[] }',
      props: { ids: ['grace', 'alan'] },
    },
  ),
  'a constant, put where a parameter has the name that it reads': scenario(
    `{ data: () => rows(), columns: columnsFor('name') }`,
    [['sort', 'base'], ['sort', 'base'], ['sort', 'name'], ['filter', 'z']],
    {
      pre: `
const prefix = 'z'
const BASE = [{ id: 'base', accessor: (r: Item) => (r.code.startsWith(prefix) ? 'a' : r.code) }]
const columnsFor = (prefix: string) => [...BASE, { id: prefix }]`,
    },
  ),
  'a callback of map that takes the index': scenario(
    `{ data: () => rows(), columns: props.ids.map((id, i) => ({ id: 'c' + id, accessor: (r) => (i === 0 ? r.code : add(i * 10, r.score)) })) }`,
    [['sort', 'cgrace'], ['sort', 'calan'], ['sort', 'calan'], ['filter', 'zulu'], ['filter', '30']],
    // The list of the columns has an `add` too on Android.
    { pre: `const add = (a: number, b: number): number => a + b`, params: 'props: { ids: string[] }', props: { ids: ['grace', 'alan'] } },
  ),
  'parameters with a default': scenario(
    `{ data: () => rows(), ...paged(), rowId: undefined, filterFn: undefined, columns: [column('name'), column('score', undefined, 'points'), column('code', (r) => r.score), keyed('grace'), keyed('Ada', props.label), keyed('Linus', props.other), named('Ada', props.other)] }`,
    [['sort', 'name'], ['sort', 'points'], ['sort', 'code'], ['sort', 'gracex'], ['sort', 'chosen'], ['sort', 'Linusx'], ['sort', 'first'], ['page', 1]],
    {
      pre: `
function column(key: string, pick: (r: Item) => unknown = (r) => r.code, id: string = key) { return { id, accessor: pick } }
const keyed = (key: string, id = key + 'x') => ({ id, accessor: (r: Item) => (r.name === key ? 'a' : r.code) })
const named = (key: string, id = key === 'Ada' ? 'first' : 'second') => ({ id, accessor: (r: Item) => r.name })
const paged = (size = 3) => ({ pageSize: size })`,
      params: 'props: { label: string; other?: string }',
      props: { label: 'chosen', other: undefined },
    },
  ),
  'optional parameters, with and without an argument': scenario(
    `{ data: () => rows(), ...paged(), columns: [orElse('a1'), orElse('a2', 'x'), compared('b1'), compared('b2', 'Ada'), early('c1'), early('c2', 'x'), text('d1'), text('d2', 'x'), own('name'), own('e2', 'x'), picked('f1'), picked('f2', (r) => r.code), inner('g1'), inner('g2', { code: 'x' })] }`,
    [['sort', 'a1'], ['sort', 'a2'], ['sort', 'b1'], ['sort', 'b2'], ['sort', 'c1'], ['sort', 'c2'], ['sort', 'd1'], ['sort', 'd2'], ['sort', 'name'], ['sort', 'e2'], ['sort', 'f1'], ['sort', 'f2'], ['sort', 'g1'], ['sort', 'g2'], ['page', 1], ['filter', 'undefined-9']],
    {
      pre: `
const orElse = (id: string, same?: string) => ({ id, accessor: (r: Item) => same ?? r.code })
const compared = (id: string, want?: string) => ({ id, accessor: (r: Item) => (want === undefined ? r.name : r.name === want ? 'z' : r.code) })
function early(id: string, same?: string) { return { id, accessor: (r: Item) => { if (same !== undefined) return same; const code = r.code; return code } } }
const text = (id: string, same?: string) => ({ id, accessor: (r: Item) => \`\${same}-\${r.score}\` })
function own(id: string, same?: string) { if (same === undefined) return { id }; return { id, accessor: (r: Item) => same + r.code } }
const picked = (id: string, pick?: (r: Item) => string) => ({ id, accessor: (r: Item) => (pick ? pick(r) : r.name) + id })
const inner = (id: string, other?: { code: string }) => ({ id, accessor: (r: Item) => other?.code ?? r.score })
const paged = (size?: number) => ({ pageSize: size ?? 2 })`,
    },
  ),
  'an object of options, taken apart or not, `null`, and functions that are called': scenario(
    `{ data: () => rows(), columns: [
      ofObject({ id: 'a1' }), ofObject({ id: 'a2', same: 'x' }), apart({ id: 'b1' }), apart({ id: 'b2', same: 'x' }), deep({ id: 'c1' }), deep({ id: 'c2', more: { label: 'x' } }),
      orNull('d1'), orNull('d2', null), orNull('d3', 'x'), upper('e1'), upper('e2', 'x'), shown('f1', (name) => name.toUpperCase()), shown('f2', () => 'x'),
      asked('g1', (r) => { const code = r.code; return code + r.name }), asked('g2', byName), flagged('h1'), flagged('h2', true),
      ...[{ id: 'i1' }, { id: 'i2', same: 'x' }].map((d, at) => ({ id: d.id, accessor: (r) => d.same ?? r.name + at })),
    ] }`,
    [['sort', 'a1'], ['sort', 'a2'], ['sort', 'b1'], ['sort', 'b2'], ['sort', 'c1'], ['sort', 'c2'], ['sort', 'd1'], ['sort', 'd2'], ['sort', 'd3'], ['sort', 'e1'], ['sort', 'e2'], ['sort', 'f1'], ['sort', 'f2'], ['sort', 'g1'], ['sort', 'g2'], ['sort', 'h1'], ['sort', 'h2'], ['sort', 'i1'], ['sort', 'i2'], ['filter', 'undefined'], ['filter', 'ADA'], ['filter', 'linus0']],
    {
      pre: `
const ofObject = (o: { id: string; same?: string }) => ({ id: o.id, accessor: (r: Item) => o.same ?? r.code })
const apart = ({ id, same }: { id: string; same?: string }) => ({ id, accessor: (r: Item) => (same === undefined ? r.score : same) })
const deep = (o: { id: string; more?: { label?: string } }) => ({ id: o.id, accessor: (r: Item) => o.more?.label ?? r.name })
const orNull = (id: string, same: string | null = null) => ({ id, accessor: (r: Item) => (same === null ? r.code : same) })
const upper = (id: string, label?: string) => ({ id, accessor: (r: Item) => label?.trim().toUpperCase() ?? r.name })
const shown = (id: string, show: (name: string) => string) => ({ id, accessor: (r: Item) => show(r.name) })
const byName = (r: Item): string => r.code.toUpperCase()
const asked = (id: string, show?: (r: Item) => string) => ({ id, accessor: (r: Item) => show?.(r) ?? 'none' })
const flagged = (id: string, isBig?: boolean) => ({ id, accessor: (r: Item) => (!isBig && r.score > 9 ? r.name : String(isBig)) })`,
    },
  ),
  'functions that get a sum, a choice, a condition or a call, and chains that `null` ends': scenario(
    `{ data: () => rows(), columns: [
      sum('a1', (text) => text.slice(0, 2)), sum('a2', (text) => { const long = text + 'y'; return long.slice(3) }), sum('a3', (text) => (text.length > 4 ? text : text + text)),
      choice('b1', (text) => text.slice(0, 1) + '9'), choice('b2', (text) => text.toUpperCase().slice(-2)),
      condition('c1', (isBig) => (!isBig ? 'x' : 'z')), condition('c2', (isBig) => (isBig && 1 > 0 ? 'x' : 'z')),
      minus('d1', (n) => 100 - n), minus('d2', (n) => -n), minus('d3', (n) => n * 2), less('e1', 2 - 5),
      call('f1', (text) => text + '!'), call('f2', lastTwo), row('f3', (r) => { const code = reversed(r.code); return code + r.score }),
      upper('g1', null), upper('g2', 'x'), deep('h1', null), deep('h2', { label: 'w' }), given('i1', null), given('i2', (text) => text + 'q'), first('j1', null), first('j2', ['v']),
      shown('k1', {}), shown('k2', { show: (r) => reversed(r.code) + r.id }), tags('l1', (list) => (list.length > 3 ? list.join('-') : list.join('') + list.length)),
    ] }`,
    [
      ...['a1', 'a2', 'a3', 'b1', 'b2', 'c1', 'c2', 'd1', 'd2', 'd3', 'e1', 'f1', 'f2', 'f3', 'g1', 'g2', 'h1', 'h2', 'i1', 'i2', 'j1', 'j2', 'k1', 'k2', 'l1'].map((id): Step => ['sort', id]),
      ...['x9', 'IG', 'z', 'az', '-60', '17y', 'a-l'].map((query): Step => ['filter', query]),
    ],
    {
      pre: `
function reversed(text: string): string { let out = ''; for (const c of text.split('')) { out = c + out } return out }
function lastTwo(text: string): string { let out = ''; for (const c of text.split('')) { out = (out + c).slice(-2) } return out }
const sum = (id: string, show: (text: string) => string) => ({ id, accessor: (r: Item) => show(r.code + r.id) })
const choice = (id: string, show: (text: string) => string) => ({ id, accessor: (r: Item) => show(r.score > 20 ? 'xxx' : r.name) })
const condition = (id: string, show: (isBig: boolean) => string) => ({ id, accessor: (r: Item) => show(r.score > 20 || r.id > 3) })
const minus = (id: string, show: (n: number) => number) => ({ id, accessor: (r: Item) => show(r.score - 50) })
const less = (id: string, by: number) => ({ id, accessor: (r: Item) => r.score * by })
const call = (id: string, show: (text: string) => string) => ({ id, accessor: (r: Item) => show(reversed(r.code)) })
const row = (id: string, show: (r: Item) => string) => ({ id, accessor: (r: Item) => show(r) })
const upper = (id: string, label: string | null) => ({ id, accessor: (r: Item) => label?.toUpperCase() ?? r.name })
const deep = (id: string, more: { label: string } | null) => ({ id, accessor: (r: Item) => more?.label ?? r.code })
const given = (id: string, show: ((text: string) => string) | null) => ({ id, accessor: (r: Item) => show?.(r.code) ?? r.name })
const first = (id: string, list: string[] | null) => ({ id, accessor: (r: Item) => list?.[0] ?? r.code })
const shown = (id: string, { show }: { show?: (r: Item) => string }) => ({ id, accessor: (r: Item) => show?.(r) ?? r.name })
const tags = (id: string, show: (list: string[]) => string) => ({ id, accessor: (r: Item) => show(r.code.split('').filter((c) => c !== 'z')) })`,
    },
  ),
  'a default that reads a constant, and one that reads the parameter before it': scenario(
    `{ data: () => rows(), columns: [{ id: 'name' }, { id: 'code' }], ...paged() }`,
    [['sort', 'name'], ['page', 1], ['sort', 'code'], ['page', 1], ['filter', 'a']],
    { pre: `const SIZE = 1\nconst paged = (half = SIZE, size = half * 2) => ({ pageSize: size })` },
  ),
  'other things with the name of a list of columns': scenario(
    `{ data: () => rows(), columns, filterFn: (r, query, columns) => columns.length === 2 && count(['a']) === 1 && r.name.includes(query) }`,
    [['sort', 'name'], ['sort', 'x'], ['filter', 'a'], ['filter', 'Linus']],
    {
      pre: `
const columns: TableColumn<Item>[] = [{ id: 'name' }, { id: 'x', accessor: (r) => r.code }]
const count = (columns: string[]): number => columns.length`,
      beside: `
export function Other() {
  const columns = signal(3)
  return <Button onPress={() => columns.set(4)}>{String(columns())}</Button>
}`,
    },
  ),
  'no columns: an id is the field of that name': scenario(`{ data: rows }`, [['sort', 'score'], ['sort', 'name'], ['sort', 'name'], ['sort', 'missing'], ['filter', 'ada']], {
    // The table knows the fields of a row by name only when the component asks for a column that the source does not give.
    use: `<Button onPress={() => t.toggleSort('score')}>Sort</Button>`,
  }),
  'a filter that asks the columns': scenario(
    `{
    data: () => rows(),
    columns: [{ id: 'code', accessor: (r) => r.code }, { id: 'score', accessor: (r) => r.score }, { id: 'name' }],
    filterFn: (r, query, columns) => columns.length === 3 && columns.some((c) => c.id !== 'name' && String(c.accessor?.(r)).includes(query)),
  }`,
    [['filter', 'a'], ['filter', '20'], ['filter', 'Linus']],
  ),
  ...Object.fromEntries(
    Object.entries({
      'a constant of the file': { pre: `const hasIt = ${ASKS_COLUMNS}` },
      'a function of the file': { pre: `function hasIt(r: Item, query: string, columns: readonly TableColumn<Item>[]): boolean { const asked = columns.filter((c) => c.id !== 'name'); return asked.some((c) => String(c.accessor?.(r) ?? '').includes(query)) }` },
      'a constant of the file, in options that are spread': { pre: `const hasIt = ${ASKS_COLUMNS}\nconst BASE = { pageSize: 3, filterFn: hasIt }`, options: '...BASE' },
      'a constant of the component': { body: `const hasIt = ${ASKS_COLUMNS}` },
    }).map(([label, { options = 'filterFn: hasIt', ...more }]): [string, Scenario] => [
      `a filter by its name that asks the columns: ${label}`,
      scenario(`{ data: () => rows(), columns: [{ id: 'code', accessor: (r) => r.code }, { id: 'score', accessor: (r) => r.score }, { id: 'name' }], ${options} }`, [['filter', 'a'], ['filter', '20'], ['filter', 'Linus'], ['filter', 'u']], more),
    ]),
  ),
  'dates, and values of more than one type': scenario(
    `{ data: () => rows(), columns: [{ id: 'at' }, { id: 'size' }, { id: 'either', accessor: (r) => either(r) }, { id: 'when', accessor: (r) => r.at }] }`,
    [['sort', 'at'], ['sort', 'at'], ['sort', 'size'], ['sort', 'either'], ['sort', 'when'], ['filter', 'jan 04'], ['filter', '2026'], ['filter', 'xl'], ['filter', '9']],
    { pre: `function either(r: Item): string | number { return r.score > 10 ? r.name : r.score }` },
  ),
}

describe.each(Object.entries(SHAPES))('createTableState options — %s', (_label, sc) => {
  const expected = web(sc)

  it('the steps show different rows (the fixture is not vacuous)', () => {
    expect(new Set(expected).size).toBeGreaterThan(3)
  })

  it('nothing is warned', () => {
    expect(transform(sc.src, { target: 'swift' }).warnings).toEqual([])
    expect(transform(sc.src, { target: 'kotlin' }).warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('Swift', { timeout: 300_000 }, () => {
    expect(swift(sc)).toEqual(expected)
  })

  it.runIf(isKotlincAvailable() && jvmPath() !== undefined)('Kotlin', { timeout: 300_000 }, () => {
    expect(kotlin(sc)).toEqual(expected)
  })
})

interface Holder {
  /** Imports and module-level declarations. */
  pre?: string
  rowType?: string
  /** Body-level declarations before the table. */
  body?: string
  /** The component's parameter list. */
  params?: string
  /** What the component shows besides the rows. */
  use?: string
}

/** A component holding one table, compiled for `target`; a compile error is thrown. */
function holding(options: string, target: 'swift' | 'kotlin', holder: Holder = {}): { code: string; warnings: string[] } {
  const { pre = '', rowType = '{ id: number; name: string }', body = '', params = 'props: { category: string; items: Row[] }', use = '' } = holder

  return transform(
    `
import { computed, signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Button, Stack, Text, For } from '@pyreon/primitives'
${pre}
type Row = ${rowType}
const PREFIX = 'row-'
const category = 'module'
type Lab = { a: string }
function lab(o: Lab): string { return o.a }
export function T(${params}) {
  const rows = signal<Row[]>([])
  const query = signal('')
  ${body}
  const t = createTableState(${options})
  return (<Stack>${use}<For each={t.rows()}>{(u) => <Text>{String(u.id)}</Text>}</For></Stack>)
}
`,
    { target },
  )
}

const ROUTER = "import { useLoaderData, useParams } from '@pyreon/router'"
const HOOKS = "import { useColorScheme, useFetch, useToggle } from '@pyreon/hooks'"

const byAccessor = (body: string): string => `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row) => ${body} }] }`
const byData = (body: string): string => `{ data: () => ${body}, columns: [{ id: 'name' }] }`

// The engine is made once, outside the component's body (a stored property's initializer on SwiftUI, a `remember` block
// on Compose). Functions that read the component go through `follow`, which runs with it.
describe.each(['swift', 'kotlin'] as const)('createTableState — a function that reads the component (%s)', (target) => {
  /** Label, options, what Compose compares between two runs, and the component. */
  const following: [string, string, string, Holder?][] = [
    ['a filterFn reading a prop', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => r.name === props.category && r.name.includes(q) }`, 'category'],
    ['an accessor reading a prop', byAccessor('props.category + r.name'), 'category'],
    ['a rowId reading a prop', `{ data: () => rows(), columns: [{ id: 'name' }], rowId: (r: Row) => props.category + String(r.id) }`, 'category'],
    ['a nested block body reading a prop', byAccessor(`[r.name].map((n) => { const x = n + props.category; return x })`), 'category'],
    ['a destructured prop', byAccessor('category + r.name'), 'category', { params: '{ category }: { category: string }' }],
    ['a route param from a pattern', byAccessor('id + r.name'), 'id', { pre: ROUTER, body: 'const { id } = useParams<{ id: string }>()' }],
    ['an object literal in an accessor', byAccessor('lab({ a: props.category })'), 'category'],
    ['a list of object literals', byAccessor("[{ a: props.category }].map((o) => lab(o)).join('')"), 'category'],
    ['a name a nested parameter hides elsewhere', byAccessor(`[r.name].map((category) => category).join('') + category`), 'category', { params: '{ category }: { category: string }' }],
    ['data reading a prop', byData('props.items'), 'items'],
    ['data reading a computed over a prop', byData('shown()'), 'items', { body: 'const shown = computed(() => props.items.filter((r) => r.id > 1))' }],
    ['data reading a computed over a computed over a prop', byData('shown()'), 'items', { body: 'const all = computed(() => props.items)\n  const shown = computed(() => all().filter((r) => r.id > 1))' }],
    ['data reading a function over a prop', byData('list()'), 'items', { body: 'const list = () => props.items' }],
    ['data reading a const over a prop', byData('list'), 'items', { body: 'const list = props.items' }],
    ['data reading a route param', byData('rows().filter((r) => r.name === id)'), 'id', { pre: ROUTER, body: 'const { id } = useParams<{ id: string }>()' }],
    ['data reading a prop in an object literal', byData('rows().map((r) => ({ ...r, name: props.category }))'), 'category'],
    ['data reading the colour scheme', byData('rows().filter((r) => r.name === scheme())'), 'scheme', { pre: HOOKS, body: 'const scheme = useColorScheme()' }],
  ]
  // Compose follows the read of a signal by itself, wherever the function stands.
  const state: [string, string, Holder?][] = [
    ['a filterFn reading a signal', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => r.name.includes(query()) }`],
    ['an accessor reading a hook', byAccessor("(on() ? 'x' : 'y') + r.name"), { pre: HOOKS, body: 'const { value: on } = useToggle(false)' }],
    ['a spread in an object literal', byAccessor('lab({ a: r.name, ...{ a: query() } })')],
  ]
  const own: [string, string, Holder?][] = [
    ['its parameters, a nested parameter and a module-scope const', `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row) => [r.name].map((n) => PREFIX + n) }], rowId: (r: Row) => PREFIX + String(r.id), filterFn: (r: Row, q: string) => r.name.includes(q) }`],
    ['an object literal of the row', byAccessor('lab({ a: r.name + PREFIX })')],
    ['an object literal of a nested parameter', byAccessor("[r.name].map((query) => lab({ a: query })).join('')")],
    ['a nested parameter spelled like a prop', byAccessor(`[r.name].map((category) => category + '!')`)],
    ['the parameter of a Map built from pairs', byAccessor(`new Map([r].map((query) => [query.name, 1])).get('a') ?? 0`)],
    ['a nested parameter spelled like a signal', byAccessor(`[r.name].map((query) => query + '!')`)],
    ['a nested local spelled like a signal', byAccessor(`[r.name].map((n) => { const query = n + '!'; return query })`)],
    ['data of a request', byData('list.data() ?? []'), { pre: HOOKS, body: "const list = useFetch<Row[]>('/rows')" }],
    ['data of a computed over a signal', byData('shown()'), { body: 'const shown = computed(() => rows().filter((r) => r.id > 1))' }],
  ]

  it.each(following)('%s: the table follows it', (_label, options, read, holder) => {
    const { code, warnings } = holding(options, target, holder)
    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'let _ = t.follow(data: ' : `.follow(listOf<Any?>(${read}), `)
  })

  it.each(state)('%s: a signal is read where the function runs', (_label, options, holder) => {
    const { code, warnings } = holding(options, target, holder)
    expect(warnings).toEqual([])
    expect(code.includes('t.follow(')).toBe(target === 'swift')
  })

  it.each(own)('%s: the table is made with its options', (_label, options, holder) => {
    const { code, warnings } = holding(options, target, holder)
    expect(warnings).toEqual([])
    expect(code).not.toContain('.follow(')
  })

  it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())('each builds', { timeout: 600_000 }, () => {
    for (const [label, options, holder] of [...following.map(([label, options, , holder]) => [label, options, holder] as const), ...state, ...own]) {
      const { code } = holding(options, target, holder)
      const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(verdict.ok, `${label}: ${verdict.error}`).toBe(true)
    }
  })

  // The web reads the module's; natively a prop is read by its bare name.
  it.each([
    ['an accessor', byAccessor('category + r.name')],
    ['`data`', byData('rows().filter((r) => r.name === category)')],
  ])('a module-scope const spelled like a prop stops the build in %s', (_label, options) => {
    expect(() => holding(options, target)).toThrow(/reads the module-scope `category`, and the component `T` has a prop of the same name.*Rename one of them/)
  })

  it('rows whose type is not known are named', () => {
    expect(holding(byData('load()'), target, { pre: 'declare function load(): any' }).warnings).toContainEqual(expect.stringMatching(/^createTableState `t`: the type of its rows is not known here.*signal<Row\[\]>/))
  })

  it('the sort direction is its text', () => {
    const { code, warnings } = holding(byData('rows()'), target, { use: "<Text>{t.sortDirection() === 'asc' ? 'up' : 'down'}</Text>" })
    expect(warnings).toEqual([])
    expect(code).toContain('t.sortDirection == "asc"')
  })

  const EXACT = 'const exact = (r: { name: string }, q: string) => r.name === q'
  const refused: [string, string, RegExp, Holder?][] = [
    ['options that nobody knows', 'load()', /its options are not an object that the source gives/, { pre: 'declare function load(): any' }],
    ['options from a function that gets a prop', `{ ...sized(props.category), data: () => rows() }`, /may not depend on a value of the running app/, { pre: `const sized = (name: string) => ({ columns: [{ id: name }], ...(name === 'x' ? load() : {}) })\ndeclare function load(): any` }],
    ['no data', `{ columns: [{ id: 'name' }] }`, /it has no `data`/],
    ['data that is a value', `{ data: [], columns: [{ id: 'name' }] }`, /`data` is a value: write a function that gives the rows/],
    ['an unknown option', `{ data: () => rows(), columns: [{ id: 'name' }], manualSorting: true }`, /`manualSorting` is not an option of a table \(`data`, `columns`, `pageSize`, `rowId`, `filterFn`\)/],
    ['a key that only the running app knows', `{ data: () => rows(), columns: [{ id: 'name' }], [props.category]: 5 }`, /one of its keys is only known when the app runs/],
    ['a column without an id', `{ data: () => rows(), columns: [{ accessor: (r: Row) => r.name }] }`, /a column has no `id`/],
    ['columns that nobody knows', `{ data: () => rows(), columns: load() }`, /`columns` is not a list that the source gives/, { pre: 'declare function load(): any' }],
    ['an accessor that is no function', `{ data: () => rows(), columns: [{ id: 'name', accessor: 'name' }] }`, /`accessor` is not a function/],
    ['an accessor with two parameters', `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row, x: number) => x }] }`, /`accessor` is called with one value, and this function takes 2/],
    ['a filterFn that a condition chooses', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: props.category ? exact : undefined }`, /a condition chooses `filterFn`\. Give it one function and write the condition inside: `filterFn: \(row, query\) => /, { pre: EXACT }],
    ['a filterFn in options that a condition adds', `{ data: () => rows(), columns: [{ id: 'name' }], ...(props.category ? { filterFn: exact } : {}) }`, /a condition chooses `filterFn`/, { pre: EXACT }],
    ['a rowId in options that a condition adds', `{ data: () => rows(), columns: [{ id: 'name' }], ...(props.category && { rowId: (r: Row) => r.name }) }`, /a condition chooses `rowId`/],
    [
      'a filter that asks the columns and is called elsewhere too',
      `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: asks }`,
      /The function `asks` is called by a runtime of iOS and Android with a value of its own type, and it is used here too, where its parameter has no native type/,
      { pre: `import type { TableColumn } from '@pyreon/table'`, body: `const asks = (r: Row, q: string, columns: readonly TableColumn<Row>[]): boolean => columns.length > 0 && r.name === q\n  const any = () => asks(rows()[0]!, 'a', [])` },
    ],
    ['one of two accessors', `{ data: () => rows(), columns: [{ id: 'name', accessor: props.category ? (r: Row) => r.id : (r: Row) => r.name }] }`, /a condition chooses `accessor`/],
    ['one of two sources of rows', `{ data: props.category ? () => rows() : () => props.items, columns: [{ id: 'name' }] }`, /a condition chooses `data`/],
    [
      'a constant that reads what a function around it has too',
      `{ data: () => rows(), columns: columnsFor(props.category) }`,
      /`BASE` reads `limit` of the file, and a function around this place has another `limit`\. .*rename one of the two/,
      { pre: `const limit = 'b'\nconst BASE = [{ id: 'name', accessor: (r: { name: string }) => (r.name === limit ? 'z' : r.name) }]\nconst columnsFor = (limit: string) => [...BASE, { id: limit }]` },
    ],
    [
      'a field of a constant that reads what a callback around it has too',
      `{ data: () => rows(), columns: props.items.map((limit) => ({ id: limit.name, accessor: PICK.accessor })) }`,
      /`PICK` reads `limit` of the file, and a function around this place has another `limit`/,
      { pre: `const limit = 1\nconst PICK = { accessor: (r: { id: number }) => (r.id > limit ? 'a' : 'b') }` },
    ],
    [
      'a constant of the component that reads what a callback around it has too',
      `{ data: () => rows(), columns: props.items.map((limit) => ({ id: limit.name, accessor: pick.accessor })) }`,
      /`pick` reads `limit` of the component, and a function around this place has another `limit`/,
      { body: `const limit = 1\n  const pick = { accessor: (r: Row) => (r.id > limit ? 'a' : 'b') }` },
    ],
    [
      'a function of the file that has the name of a prop',
      `{ data: () => rows(), columns: columnsFor('name') }`,
      /`columns` is not a list that the source gives/,
      { pre: `const columnsFor = (id: string) => [{ id }]`, params: '{ columnsFor }: { columnsFor: (id: string) => { id: string }[] }' },
    ],
    [
      'a function that is given to one with a callback of the same name in it',
      `{ data: () => rows(), columns: columnsFor((r) => r.name + row, props.items) }`,
      /a function that is given to it reads a name that the called function has another one of\. Rename one of the two/,
      { body: `const row = 'x'`, pre: `type Named = { name: string }\nconst columnsFor = (pick: (r: Named) => string, all: Named[]) => all.map((row) => ({ id: row.name, accessor: pick }))` },
    ],
    ...Object.entries({
      'its value is used twice and can be another one each time': 'show(next(r.name))) = (text) => text + text',
      'its value is a random number that is used twice': 'show(String(Math.random()))) = (text) => text + text',
      'its value does something and is not used': `show(next(r.name))) = () => 'x'`,
      'its value does something, and something else is read before it': 'show(next(r.name))) = (text) => asked + text',
      'its value is read in a function in it': `show(next(r.name))) = (text) => ['a', 'b'].map((c) => c + text).join('')`,
      'a function in it has a parameter of the same name': `show(r.name)) = (text) => ['a', 'b'].map((r) => text + r).join('-')`,
      'a branch declares a name again': `show(r.name)) = (text) => { const it = text; if (text.length > 3) { const it = 'x'; if (text.length > 9) return it } return it }`,
      'it has a loop': `show(r.name)) = (text) => { let out = ''; for (const c of ['a']) { out = out + c + text } return out }`,
      'it has a loop and no parameter': `show(r.name)) = () => { let out = ''; for (const c of ['a']) { out = out + c } return out }`,
    }).map(([why, form]): [string, string, RegExp, Holder] => {
      const [body, given] = form.split(') = ') as [string, string]

      return [
        `a function that a column gets, when ${why},`,
        `{ data: () => rows(), columns: [column('a', ${given})] }`,
        /a function in it cannot be written where it is called\. Give that function a name of its own, in the component or at the top of the file, and use the name\./,
        { pre: `let asked = 0\nfunction next(text: string): string { asked = asked + 1; return text + asked }\nconst column = (id: string, show: (text: string) => string) => ({ id, accessor: (r: { name: string }) => ${body} })` },
      ]
    }),
    ['a constant that a function changes', `{ data: () => rows(), columns: COLUMNS }`, /`columns` is not a list that the source gives/, { pre: `const COLUMNS = [{ id: 'name' }]`, body: `const more = () => { COLUMNS.push({ id: 'id' }) }` }],
  ]

  it.each([
    ['given to a function of the file', `[column('a', twice)]`, `const column = (id: string, show: Show) => ({ id, accessor: (r: { name: string }) => show(r.name) })`],
    ['in an object that is given to one', `[column({ id: 'a', show: twice })]`, `const column = (o: { id: string; show: Show }) => ({ id: o.id, accessor: (r: { name: string }) => o.show(r.name) })`],
    ['in a list', `[{ id: 'a', show: twice }].map((d) => ({ id: d.id, accessor: (r) => d.show(r.name) }))`, ''],
  ])('a function of the component, %s, is called by its name, and what it reads is live', (_label, columns, pre) => {
    const { code, warnings } = holding(`{ data: () => rows(), columns: ${columns} }`, target, {
      pre: `type Show = (text: string) => string\n${pre}`,
      body: `const isWide = signal(false)\n  const twice = (text: string): string => { const all = text + props.category; return isWide() ? all + all : all }`,
    })
    expect(warnings).toEqual([])
    expect(code).toMatch(/PyreonTableColumn\((?:id: )?"a".*\btwice\(r\.name\)/)
    // A prop is another value in the next run of the component.
    expect(code).toMatch(target === 'swift' ? /let _ = t\.follow\(/ : /\}\.follow\(listOf<Any\?>\(category\)/)
    const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
    expect(verdict.ok, verdict.error).toBe(true)
  })

  it.each([
    ['a signal', 'word'],
    ['a computed that reads a prop', 'label'],
  ])('%s of the component, given by its name, is read whenever the table asks', (_label, name) => {
    const { code, warnings } = holding(`{ data: () => rows(), columns: [column('a', ${name})] }`, target, {
      pre: `const column = (id: string, read: () => string) => ({ id, accessor: (r: { name: string }) => r.name + read() })`,
      body: `const word = signal('x')\n  const label = computed(() => word() + props.category)`,
    })
    expect(warnings).toEqual([])
    // Kept under a name of its own, it would be the value of the first run.
    expect(code).toMatch(new RegExp(`PyreonTableColumn\\((?:id: )?"a".*r\\.name \\+ ${name}\\b`))
    expect(code).not.toMatch(/\b(?:let|val) read\b/)
    // A prop is another value in the next run of the component.
    if (target === 'kotlin' && name === 'label') expect(code).toMatch(/\}\.follow\(listOf<Any\?>\(category\)/)
    const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
    expect(verdict.ok, verdict.error).toBe(true)
  })

  it.each(refused)('%s stops the build, with its line', (_label, options, message, holder) => {
    expect(() => holding(options, target, holder)).toThrow(message)
    expect(() => holding(options, target, holder)).toThrow(/^\[Pyreon\] \S+:\d+:\d+: /)
  })
})

describe('a table is made outside the body of its component', () => {
  it.runIf(isSwiftcAvailable())('Swift: a stored property cannot read the view it belongs to', { timeout: 120_000 }, () => {
    const view = (accessor: string): string => `struct T: View {
  let category: String
  @State private var read: (String) -> String = { r in ${accessor} }
  var body: some View { Text(verbatim: read("a")) }
}`
    expect(validateSwiftWithStubs(view('r')).ok).toBe(true)
    expect(validateSwiftWithStubs(view('category + r')).error).toMatch(/cannot use instance member 'category' within property initializer/)
  })

  // Three plain `val`s hold one stable handle, whose reads are live; every other one is a value of this run.
  it('every plugin declaration Compose reads as a plain value says so (`snapshot`)', () => {
    const plain = FIRST_PARTY_PLUGINS.flatMap((plugin) =>
      Object.entries(plugin.decls ?? {}).flatMap(([type, decl]) => {
        const text = String(decl.kotlin)

        return text.includes('`val ') && !text.includes('remember') ? [[`${plugin.name}/${type}`, decl.snapshot === true] as const] : []
      }),
    )
    expect(plain.filter(([, snapshot]) => !snapshot).map(([name]) => name)).toEqual(['@pyreon/router/navigate', '@pyreon/router/router-handle', '@pyreon/url-state/url-state'])
    expect(plain.length).toBeGreaterThan(8)
  })
})
