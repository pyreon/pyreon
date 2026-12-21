import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { createTableState } from '../../../../fundamentals/table/src/state'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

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

type Row = { id: number; name: string; code: string; score: number; note: string | null }

/** The steps every arm runs, in order; each prints one line. */
function web(): string[] {
  // `const __v = …; return __v`: a bare `return (…)` would return the transpiler's `"use strict"` prologue instead.
  const value = (text: string, names: string[], args: unknown[]): unknown =>
    new Function(...names, `${ts.transpileModule(`const __v = ${text}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}\nreturn __v`)(...args)
  const data = value(ROWS, [], []) as Row[]
  const options = value(OPTIONS, ['rows', 'PAGE'], [() => data, 2]) as Parameters<typeof createTableState<Row>>[0]
  const t = createTableState<Row>(options)
  const ids = (): string => t.rows().map((r) => String(r.id)).join(',')
  const out: string[] = []
  out.push(ids())
  t.toggleSort('name')
  out.push(ids())
  t.toggleSort('name')
  out.push(ids())
  t.toggleSort('weight')
  out.push(ids())
  t.setPage(1)
  out.push(ids())
  t.toggleSort('note')
  t.setPage(0)
  out.push(ids())
  t.setFilter('z')
  out.push(`${ids()}|${t.filteredCount()}|${t.pageCount()}`)
  const first = t.rows()[0]!
  t.toggleSelected(t.rowId(first, 0))
  out.push(`${t.rowId(first, 0)}|${t.selectedIds().join(',')}|${t.isSelected(t.rowId(first, 0))}`)

  return out
}

const TABLE = join(__dirname, '../../../../fundamentals/table/native')

/** The lines of an emit above the component, plus the component's `rows` and `t` declarations rewritten by `local`. */
function pieces(code: string, component: RegExp, local: (line: string) => string): { head: string; locals: string } {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => component.test(l))
  const decl = (name: string): string => local(lines.find((l, i) => i > at && new RegExp(`\\b${name}\\b.*=`).test(l))!.trim())

  return { head: lines.slice(0, at).filter((l) => !l.startsWith('import ')).join('\n'), locals: `${decl('rows')}\n${decl('t')}` }
}

function swift(): string[] {
  const { code } = transform(SRC, { target: 'swift' })
  const { head, locals } = pieces(code!, /^struct T: View/, (l) => l.replace(/^@State private var/, 'var'))
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-swift-'))
  try {
    const main = `import Foundation
${head}
if #available(macOS 14.0, *) {
${locals}
t.setData { rows }
func ids() -> String { t.rows().map { String($0.id) }.joined(separator: ",") }
print(ids())
t.toggleSort("name"); print(ids())
t.toggleSort("name"); print(ids())
t.toggleSort("weight"); print(ids())
t.setPage(1); print(ids())
t.toggleSort("note"); t.setPage(0); print(ids())
t.setFilter("z"); print("\\(ids())|\\(t.filteredCount())|\\(t.pageCount())")
let first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
print("\\(t.rowId(first, 0))|\\(t.selectedIds().joined(separator: ","))|\\(t.isSelected(t.rowId(first, 0)))")
} else { print("HOST-TOO-OLD") }
`
    writeFileSync(join(dir, 'main.swift'), main)
    const runtime = join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime')
    execFileSync(
      'swiftc',
      ['-o', join(dir, 'run'), join(TABLE, 'swift/PyreonTableState.swift'), join(runtime, 'PyreonNumber.swift'), join(dir, 'main.swift')],
      { stdio: 'pipe' },
    )

    return execFileSync(join(dir, 'run'), { encoding: 'utf8' }).trim().split('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function kotlin(): string[] {
  const { code } = transform(SRC, { target: 'kotlin' })
  const { head, locals } = pieces(code!, /^@Composable$/, (l) => l)
  const engine = readFileSync(join(TABLE, 'kotlin/com/pyreon/runtime/PyreonTableState.kt'), 'utf8')
    .replace(/^package .*$/m, '')
    .replace(/^import .*$/gm, '')
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-table-kotlin-'))
  try {
    const main = `${KOTLIN_COMPOSE_STUBS}
${engine}
${head.replace(/^@Serializable\n/gm, '')}
fun main() {
${locals}
fun ids(): String = t.rows().joinToString(",") { it.id.toString() }
println(ids())
t.toggleSort("name"); println(ids())
t.toggleSort("name"); println(ids())
t.toggleSort("weight"); println(ids())
t.setPage(1); println(ids())
t.toggleSort("note"); t.setPage(0); println(ids())
t.setFilter("z"); println("\${ids()}|\${t.filteredCount()}|\${t.pageCount()}")
val first = t.rows()[0]
t.toggleSelected(t.rowId(first, 0))
println("\${t.rowId(first, 0)}|\${t.selectedIds().joinToString(",")}|\${t.isSelected(t.rowId(first, 0))}")
}
`
    writeFileSync(join(dir, 'main.kt'), main)
    try {
      execFileSync('kotlinc', ['-nowarn', join(dir, 'main.kt'), '-include-runtime', '-d', join(dir, 'p.jar')], { stdio: 'pipe' })
    } catch (e) {
      throw new Error(`the Kotlin table emit does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`)
    }

    return execFileSync(jvmPath()!, ['-jar', join(dir, 'p.jar')], { encoding: 'utf8' }).trim().split('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('createTableState options — the same rows as the web, by execution', () => {
  const expected = web()

  it('the web reference exercises every option (the fixture is not vacuous)', () => {
    // Sorted by the accessor (`code`), not by `row.name`: alpha, yak, zebra, zeta, zulu → first page 40,20.
    expect(expected[1]).toBe('40,20')
    // `filterFn` is a prefix match on `code` (3 rows), where the default filter would match 'z' nowhere in these columns' text but `code`.
    expect(expected[6]).toMatch(/\|3\|2$/)
    // `rowId` reads the row's id and the index.
    expect(expected[7]).toMatch(/^\d+:0\|\d+:0\|true$/)
  })

  it.runIf(isSwiftcAvailable() && process.platform === 'darwin')('Swift', { timeout: 300_000 }, () => {
    expect(swift()).toEqual(expected)
  })

  it.runIf(isKotlincAvailable() && jvmPath() !== undefined)('Kotlin', { timeout: 300_000 }, () => {
    expect(kotlin()).toEqual(expected)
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

  it('an accessor returning what a cell cannot carry is named', () => {
    const r = compile(`{ data: () => rows(), columns: [{ id: 'tags', accessor: (r: Row) => r.tags }] }`)

    expect(r.lowered).toBe(true)
    expect(r.warnings.join('\n')).toMatch(/the `accessor` of column `tags` does not return a string, a number or a boolean/)
  })
})
