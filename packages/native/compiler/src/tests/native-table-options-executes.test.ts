import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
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
 * The native plugin used to read only `data`, `pageSize` and a column's `id`. A column `accessor`, `rowId` and
 * `filterFn` compiled, were dropped with no warning, and the table then sorted and filtered by `row[id]`, selected by
 * index and matched with the default filter. Every option now either lowers or is refused by name (the second
 * describe).
 *
 * Honest limit: the Kotlin arm runs against the stub `mutableStateOf` (a plain mutable box), as
 * `store-model-emit-executes.test.ts` does. That proves the values; it does not prove recomposition.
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

/** One step every arm runs; each prints `ids|filteredCount|pageCount`. */
type Step = readonly ['sort', string] | readonly ['page', number] | readonly ['filter', string]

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
    new Function(...names, `${ts.transpileModule(`const __v = ${text}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}\nreturn __v`)(...args)
  const data = value(sc.rows, [], []) as AnyRow[]
  const options = value(sc.options, ['rows', ...Object.keys(sc.consts)], [() => data, ...Object.values(sc.consts)]) as Parameters<typeof createTableState<AnyRow>>[0]
  const t = createTableState<AnyRow>(options)
  const line = (): string => `${t.rows().map((r) => String(r.id)).join(',')}|${t.filteredCount()}|${t.pageCount()}`
  const out: string[] = [line()]
  for (const [op, arg] of sc.steps) {
    if (op === 'sort') t.toggleSort(arg)
    else if (op === 'page') t.setPage(arg)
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

/** The lines of an emit above the component, plus the component's `rows` and `t` declarations rewritten by `local`. */
function pieces(code: string, component: RegExp, local: (line: string) => string): { head: string; locals: string } {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => component.test(l))
  const decl = (name: string): string => local(lines.find((l, i) => i > at && new RegExp(`\\b${name}\\b.*=`).test(l))!.trim())

  return { head: lines.slice(0, at).filter((l) => !l.startsWith('import ')).join('\n'), locals: `${decl('rows')}\n${decl('t')}` }
}

/** The steps as statements of one target; `print` wraps the line expression. */
function script(sc: Scenario, call: (step: Step) => string, print: string): string {
  return sc.steps.map((step) => `${call(step)}; ${print}`).join('\n')
}

function swift(sc: Scenario): string[] {
  const { code } = transform(sc.src, { target: 'swift' })
  const { head, locals } = pieces(code!, /^struct T: View/, (l) => l.replace(/^@State private var/, 'var'))
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-swift-'))
  try {
    const steps = script(sc, ([op, arg]) => (op === 'sort' ? `t.toggleSort("${arg}")` : op === 'page' ? `t.setPage(${arg})` : `t.setFilter("${arg}")`), 'print(line())')
    const selection = sc.selection
      ? `let first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
print("\\(t.rowId(first, 0))|\\(t.selectedIds().joined(separator: ","))|\\(t.isSelected(t.rowId(first, 0)))")`
      : ''
    const main = `import Foundation
${head}
if #available(macOS 14.0, *) {
${locals}
t.setData { rows }
func line() -> String { t.rows().map { String($0.id) }.joined(separator: ",") + "|\\(t.filteredCount())|\\(t.pageCount())" }
print(line())
${steps}
${selection}
} else { print("HOST-TOO-OLD") }
`
    writeFileSync(join(dir, 'main.swift'), main)
    try {
      execFileSync(
        'swiftc',
        ['-o', join(dir, 'run'), join(TABLE, 'swift/PyreonTableState.swift'), join(RUNTIME_SWIFT, 'PyreonNumber.swift'), join(dir, 'main.swift')],
        { stdio: 'pipe' },
      )
    } catch (e) {
      throw new Error(`the Swift table emit does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`)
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
  const { head, locals } = pieces(code!, /^@Composable$/, (l) => l)
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-kotlin-'))
  try {
    const steps = script(sc, ([op, arg]) => (op === 'sort' ? `t.toggleSort("${arg}")` : op === 'page' ? `t.setPage(${arg})` : `t.setFilter("${arg}")`), 'println(line())')
    const selection = sc.selection
      ? `val first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
println("\${t.rowId(first, 0)}|\${t.selectedIds().joinToString(",")}|\${t.isSelected(t.rowId(first, 0))}")`
      : ''
    // The stubs' `pyreonNumberString` returns "" (it exists to type-check). A cell's text is what the SHIPPED one
    // prints, so that file is compiled beside this one in its own package, and the explicit import outranks the stub.
    const main = `import com.pyreon.runtime.pyreonNumberString
${KOTLIN_COMPOSE_STUBS}
${kotlinSource(join(TABLE, 'kotlin/com/pyreon/runtime/PyreonTableState.kt'))}
${head.replace(/^@Serializable\n/gm, '')}
fun main() {
${locals}
fun line(): String = t.rows().joinToString(",") { it.id.toString() } + "|\${t.filteredCount()}|\${t.pageCount()}"
println(line())
${steps}
${selection}
}
`
    writeFileSync(join(dir, 'main.kt'), main)
    try {
      execFileSync('kotlinc', ['-nowarn', join(RUNTIME_KOTLIN, 'PyreonNumber.kt'), join(dir, 'main.kt'), '-include-runtime', '-d', join(dir, 'p.jar')], { stdio: 'pipe' })
    } catch (e) {
      throw new Error(`the Kotlin table emit does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`)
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

interface Holder {
  /** Imports and module-level declarations. */
  pre?: string
  rowType?: string
  /** Body-level declarations before the table. */
  body?: string
  /** The component's parameter list. */
  params?: string
}

/** A component holding one table, compiled for `target`; a compile error is thrown. */
function holding(options: string, target: 'swift' | 'kotlin', holder: Holder = {}): { code: string; warnings: string[] } {
  const { pre = '', rowType = '{ id: number; name: string }', body = '', params = 'props: { category: string; items: Row[] }' } = holder

  return transform(
    `
import { computed, signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Stack, Text, For } from '@pyreon/primitives'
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
  return (<Stack><For each={t.rows()}>{(u) => <Text>{String(u.id)}</Text>}</For></Stack>)
}
`,
    { target },
  )
}

const warningsOf = (options: string, target: 'swift' | 'kotlin', holder?: Holder): string[] => holding(options, target, holder).warnings

const ROUTER = "import { useLoaderData, useParams } from '@pyreon/router'"
const HOOKS = "import { useColorScheme, useFetch, useToggle } from '@pyreon/hooks'"

const byAccessor = (body: string): string => `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row) => ${body} }] }`
const byData = (body: string): string => `{ data: () => ${body}, columns: [{ id: 'name' }] }`

// The engine is built once, outside the component's body (a stored property's initializer on SwiftUI, a `remember`
// block on Compose), so a callback that reads the component's own values does not build on iOS and keeps a prop's
// first value on Android. A warning does not stop an Android build, so until it lowers (#5304) it is a compile error.
describe.each(['swift', 'kotlin'] as const)('createTableState — a callback that reads the component (%s)', (target) => {
  const refused: [string, string, RegExp, Holder?][] = [
    ['a filterFn reading a prop', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => r.name === props.category && r.name.includes(q) }`, /`filterFn` reads `props\.category` from the component `T`.*#5304/],
    ['a filterFn reading a signal', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => r.name.includes(query()) }`, /`filterFn` reads `query` from/],
    ['an accessor reading a prop', byAccessor('props.category + r.name'), /the `accessor` of column `name` reads `props\.category` from/],
    ['a rowId reading a prop', `{ data: () => rows(), columns: [{ id: 'name' }], rowId: (r: Row) => props.category + String(r.id) }`, /`rowId` reads `props\.category` from/],
    ['a nested callback reading a prop', byAccessor('[r.name].map((n) => n + props.category)'), /reads `props\.category` from/],
    ['a nested block body reading a prop', byAccessor(`[r.name].map((n) => { const x = n + props.category; return x })`), /reads `props\.category` from/],
    ['a destructured prop', byAccessor('category + r.name'), /reads `category` from/, { params: '{ category }: { category: string }' }],
    // The nested parameter hides the name inside its own callback only.
    ['a route param from a pattern', byAccessor('id + r.name'), /reads `id` from the component `T`/, { pre: ROUTER, body: 'const { id } = useParams<{ id: string }>()' }],
    ['a renamed route param', byAccessor('sel + r.name'), /reads `sel` from/, { pre: ROUTER, body: 'const { id: sel } = useParams<{ id: string }>()' }],
    ['a field of a destructured form', byAccessor('values().a + r.name'), /reads `values` from/, { pre: "import { useForm } from '@pyreon/form'", body: "const { values } = useForm({ initialValues: { a: '' }, onSubmit: () => {} })" }],
    ['a renamed field of a destructured hook', byAccessor("(on() ? 'x' : 'y') + r.name"), /reads `on` from/, { pre: HOOKS, body: 'const { value: on } = useToggle(false)' }],
    ['a nested field of a destructured object', byAccessor('c + r.name'), /reads `c` from/, { body: "const { a, b: { c } } = { a: 'x', b: { c: 'y' } }" }],
    ['an element of a destructured array', byAccessor('first + r.name'), /reads `first` from/, { body: "const [first, second] = ['x', 'y']" }],
    ['an object literal in an accessor', byAccessor('lab({ a: props.category })'), /reads `props\.category` from/],
    ['an object literal in a rowId', `{ data: () => rows(), columns: [{ id: 'name' }], rowId: (r: Row) => lab({ a: query() }) + String(r.id) }`, /`rowId` reads `query` from/],
    ['an object literal in a filterFn', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => lab({ a: props.category }) === q }`, /`filterFn` reads `props\.category` from/],
    ['a list of object literals', byAccessor("[{ a: props.category }].map((o) => lab(o)).join('')"), /reads `props\.category` from/],
    ['a spread in an object literal', byAccessor('lab({ a: r.name, ...{ a: query() } })'), /reads `query` from/],
    ['a name a nested parameter hides elsewhere', byAccessor(`[r.name].map((category) => category).join('') + category`), /reads `category` from/, { params: '{ category }: { category: string }' }],
  ]

  it.each(refused)('%s stops the compile with a named error', (_label, options, message, holder) => {
    expect(() => warningsOf(options, target, holder)).toThrow(message)
  })

  const own: [string, string][] = [
    ['its parameters, a nested parameter and a module-scope const', `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row) => [r.name].map((n) => PREFIX + n) }], rowId: (r: Row) => PREFIX + String(r.id), filterFn: (r: Row, q: string) => r.name.includes(q) }`],
    ['an object literal of the row', byAccessor('lab({ a: r.name + PREFIX })')],
    ['an object literal of a nested parameter', byAccessor("[r.name].map((query) => lab({ a: query })).join('')")],
    ['a nested parameter spelled like a prop', byAccessor(`[r.name].map((category) => category + '!')`)],
    ['the parameter of a Map built from pairs', byAccessor(`new Map([r].map((query) => [query.name, 1])).get('a') ?? 0`)],
    ['a nested parameter spelled like a signal', byAccessor(`[r.name].map((query) => query + '!')`)],
    ['a nested local spelled like a signal', byAccessor(`[r.name].map((n) => { const query = n + '!'; return query })`)],
    ['a module-scope const spelled like a prop', byAccessor('category + r.name')],
    ['a module-scope const spelled like a prop, in a filterFn', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string) => r.name === category + q }`],
    ['a module-scope const spelled like a prop, in `data`', byData('rows().filter((r) => r.name === category)')],
  ]

  it('a module-scope const spelled like a prop is the module value, not the prop', () => {
    const { code } = holding(byAccessor('category + r.name'), target, { body: 'const shown = props.category' })
    expect(code).toMatch(/\b__pyreonFn_category \+ r\.name/)
    expect(code).toMatch(target === 'swift' ? /private let __pyreonFn_category = category/ : /private val __pyreonFn_category( = | get\(\) = )category/)
  })

  it.each(own)('one reading %s compiles with no warning', (_label, options) => {
    expect(warningsOf(options, target)).toEqual([])
  })

  it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())('what is accepted builds', { timeout: 300_000 }, () => {
    for (const [label, options] of own) {
      const { code } = holding(options, target)
      const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(verdict.ok, `${label}: ${verdict.error}`).toBe(true)
    }
  })

  const following: [string, string, string, string, string?][] = [
    ['a prop', '', 'props.items', 'props.items'],
    ['a computed over a prop', 'const shown = computed(() => props.items.filter((r) => r.id > 1))', 'shown()', 'shown'],
    ['a computed over a computed over a prop', 'const all = computed(() => props.items)\n  const shown = computed(() => all().filter((r) => r.id > 1))', 'shown()', 'shown'],
    ['a function over a prop', 'const list = () => props.items', 'list()', 'list'],
    ['a const over a prop', 'const list = props.items', 'list', 'list'],
    ['a route param', 'const { id } = useParams<{ id: string }>()', 'rows().filter((r) => r.name === id)', 'id', ROUTER],
    ['a computed over a route param', 'const { id } = useParams<{ id: string }>()\n  const shown = computed(() => rows().filter((r) => r.name === id))', 'shown()', 'shown', ROUTER],
    ['loader data', 'const page = useLoaderData<{ name: string }>()', 'rows().filter((r) => r.name === page().name)', 'page', ROUTER],
    ['a prop in an object literal', '', 'rows().map((r) => ({ ...r, name: props.category }))', 'props.category'],
    ['a computed over a prop in an object literal', 'const shown = computed(() => rows().map((r) => ({ ...r, name: props.category })))', 'shown()', 'shown'],
    ['the colour scheme', 'const scheme = useColorScheme()', 'rows().filter((r) => r.name === scheme())', 'scheme', HOOKS],
  ]

  it.each(following)('`data` reading %s is named: the native table does not follow it', (_label, body, expr, name, pre) => {
    expect(warningsOf(byData(expr), target, { body, ...(pre === undefined ? {} : { pre }) }).join('\n')).toContain(`\`data\` reads \`${name}\`, which the native table does not follow`)
  })

  it('`data` reading a signal, a computed over one, or a request is not named', () => {
    expect(warningsOf(byData('list.data() ?? []'), target, { pre: HOOKS, body: "const list = useFetch<Row[]>('/rows')" })).toEqual([])
    expect(warningsOf(byData('rows()'), target)).toEqual([])
    expect(warningsOf(byData('shown()'), target, { body: 'const shown = computed(() => rows().filter((r) => r.id > 1))' })).toEqual([])
    expect(warningsOf(byData('rows().map((r) => ({ ...r, name: r.name + PREFIX }))'), target)).toEqual([])
  })

  it('a `string | number` column is named: natively it sorts as text', () => {
    const w = warningsOf(`{ data: () => rows(), columns: [{ id: 'v' }] }`, target, { rowType: '{ id: number; v: string | number }' })

    expect(w.join('\n')).toMatch(/the type of the row's `v` field \(column `v`\) could not be resolved/)
  })

  it('a Date column is named: the web orders it by its local-time text', () => {
    const w = warningsOf(`{ data: () => rows(), columns: [{ id: 'at' }, { id: 'when', accessor: (r: Row) => r.at }] }`, target, { rowType: '{ id: number; at: Date }' })

    expect(w.join('\n')).toMatch(/the row's `at` field \(column `at`\) is a Date/)
    expect(w.join('\n')).toMatch(/what the `accessor` of column `when` returns is a Date/)
  })
})

describe('why a callback that reads the component is refused', () => {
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

/** The warnings of one `createTableState(<options>)` on Swift, and whether a table was emitted. */
function compile(options: string, prelude = ''): { warnings: string[]; lowered: boolean } {
  const r = transform(
    `
import { signal } from '@pyreon/reactivity'
import { createTableState } from '@pyreon/table'
import { Stack, Text, For } from '@pyreon/primitives'
type Row = { id: number; name: string; tags: string[] }
${prelude}
export function T() {
  const rows = signal<Row[]>([{ id: 1, name: 'a', tags: [] }])
  const t = createTableState(${options})
  return (<Stack><For each={t.rows()}>{(u) => <Text>{u.name}</Text>}</For></Stack>)
}
`,
    { target: 'swift' },
  )

  return { warnings: r.warnings, lowered: (r.code ?? '').includes('PyreonTableState<') }
}

describe('createTableState options — what cannot lower is refused by name, never dropped', () => {
  const refused: [string, string, RegExp, string?][] = [
    ['a block-body accessor', `{ data: () => rows(), columns: [{ id: 'name', accessor: (r: Row) => { return r.name } }] }`, /`accessor` must be an inline expression-body arrow/],
    ['an accessor held in a variable', `{ data: () => rows(), columns: [{ id: 'name', accessor: byName }] }`, /`accessor` must be an inline expression-body arrow/, 'const byName = (r: Row) => r.name'],
    ['a filterFn that takes the columns', `{ data: () => rows(), columns: [{ id: 'name' }], filterFn: (r: Row, q: string, cols: unknown[]) => cols.length > 0 }`, /`filterFn` takes at most 2 plain parameters.*`columns`\) is not available natively/],
    ['a rowId with a destructured parameter', `{ data: () => rows(), columns: [{ id: 'name' }], rowId: ({ id }: Row) => String(id) }`, /`rowId` takes at most 2 plain parameters/],
    ['a computed pageSize', `{ data: () => rows(), columns: [{ id: 'name' }], pageSize: rows().length }`, /`pageSize` must be a whole-number literal/],
    ['a fractional pageSize', `{ data: () => rows(), columns: [{ id: 'name' }], pageSize: 2.5 }`, /`pageSize` must be a whole-number literal/],
    ['an unknown option', `{ data: () => rows(), columns: [{ id: 'name' }], manualSorting: true }`, /option `manualSorting` has no native counterpart/],
    ['an unknown column option', `{ data: () => rows(), columns: [{ id: 'name', header: 'Name' }] }`, /column option `header` has no native counterpart/],
    ['a column without an id', `{ data: () => rows(), columns: [{ accessor: (r: Row) => r.name }] }`, /every column needs a string `id`/],
    ['a computed column id', `{ data: () => rows(), columns: [{ id: rows()[0]!.name }] }`, /a column `id` must be a string literal/],
    ['a column held in a variable', `{ data: () => rows(), columns: [nameColumn] }`, /each `columns` entry must be an object literal/, `const nameColumn = { id: 'name' }`],
    ['columns held in a variable', `{ data: () => rows(), columns: COLUMNS }`, /`columns` must be an array literal/, `const COLUMNS = [{ id: 'name' }]`],
    ['spread options', `{ ...base, data: () => rows() }`, /a spread in the options cannot be read/, `const base = { columns: [{ id: 'name' }] }`],
  ]

  it.each(refused)('%s', (_label, options, message, prelude) => {
    const r = compile(options, prelude)

    expect(r.lowered).toBe(false)
    expect(r.warnings.join('\n')).toMatch(message)
  })

  it('a module-scope const pageSize and column id lower', () => {
    const r = compile(`{ data: () => rows(), columns: [{ id: NAME }], pageSize: PAGE }`, `const PAGE = 5\nconst NAME = 'name'`)

    expect(r.lowered).toBe(true)
    expect(r.warnings).toEqual([])
  })

  it('an accessor returning an array lowers with no warning (its text is the elements joined by a comma)', () => {
    const r = compile(`{ data: () => rows(), columns: [{ id: 'tags', accessor: (r: Row) => r.tags }] }`)

    expect(r.lowered).toBe(true)
    expect(r.warnings).toEqual([])
  })
})
