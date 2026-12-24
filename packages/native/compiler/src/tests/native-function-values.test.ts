// A function written as a VALUE (held by an object, a list, a map, a branch or a result) is the function itself, on every
// target. Kotlin spells a declared function's value `::name`, where its bare name is a call without its parentheses. Each
// cell runs as JavaScript and through PMTC with the real swiftc / kotlinc, and must give the web's result.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const TYPES = `type FvCol = { id: string; f: (n: number) => string }
type FvBox = { col: FvCol; more: Record<string, (n: number) => string> }
type FvDeep = { box: FvBox }
function fvA(n: number): string { return 'a' + n }
function fvB(n: number): string { return 'b' + n }
function fvHalf(): number { return 0.5 }
function fvTwo(): number { return 4 * fvHalf() }
`

const CELLS: Readonly<Record<string, string>> = {
  c_field: `export function c_field(): string { const c: FvCol = { id: 'x', f: fvA }; return c.f(1) }`,
  // A parameter with the function's name is that parameter, a value already.
  c_field_shadowed: `function fvOwn(fvA: (n: number) => string): string { const c: FvCol = { id: 'x', f: fvA }; return c.f(1) }\nexport function c_field_shadowed(): string { return fvOwn(fvB) + fvOwn((n: number) => 'own' + n) }`,
  c_field_branch: `export function c_field_branch(): string { const on = fvA(1) === 'a1'; const c: FvCol = { id: 'x', f: on ? fvB : fvA }; return c.f(1) }`,
  c_field_override: `export function c_field_override(): string { const c: FvCol = { id: 'x', f: fvA }; const d = { ...c, f: fvB }; return c.f(1) + d.f(1) }`,
  c_list: `export function c_list(): string { const fs = [fvA, fvB]; return fs.map((f) => f(2)).join(',') }`,
  // The functions of a list are called by the name of a loop variable or a callback parameter.
  c_list_answers: `export function c_list_answers(): string { const fs = [fvHalf, fvTwo]; return fs.map((f) => f()).join(';') + fs.map((f) => 'v' + f()).join(';') }`,
  c_list_loop: `export function c_list_loop(): string { let out = ''; for (const f of [fvHalf, fvTwo]) out += ',' + f()\n  return out }`,
  c_list_index: `export function c_list_index(): string { const fs = [fvHalf, fvTwo]; const f = fs[1]; const g = fs[2]; return (f === undefined ? 'none' : 'v' + f()) + (g === undefined ? 'none' : 'v' + g()) }`,
  c_list_find: `export function c_list_find(): string { const f = [fvHalf, fvTwo].find((g) => g() > 1); return f === undefined ? 'none' : 'v' + f() + [fvHalf, fvTwo].filter((g) => g() > 1).length }`,
  c_list_reduce: `export function c_list_reduce(): string { return [fvHalf, fvTwo].reduce((text, f) => text + ',' + f(), '') }`,
  c_list_of_the_file: `const fvJobs = [fvHalf, fvTwo]\nexport function c_list_of_the_file(): string { let out = ''; for (const f of fvJobs) out += ',' + f()\n  return out + fvJobs.map((f) => f()).join(';') }`,
  c_list_of_objects: `const fvCols: FvCol[] = [{ id: 'x', f: fvA }, { id: 'y', f: fvB }]\nexport function c_list_of_objects(): string { return fvCols.map((c) => c.id + c.f(3)).join(',') }`,
  c_map: `export function c_map(): string { const m: Record<string, (n: number) => string> = { a: fvA }; const f = m['a']; return f === undefined ? 'none' : f(4) }`,
  c_nested: `export function c_nested(): string { const d: FvDeep = { box: { col: { id: 'x', f: fvA }, more: { b: fvB } } }; return d.box.col.f(5) }`,
  c_result: `function fvPick(b: boolean): (n: number) => string { return b ? fvA : fvB }\nexport function c_result(): string { return fvPick(true)(6) + fvPick(false)(6) }`,
  c_result_statement: `function fvFind(b: boolean): (n: number) => string { if (b) return fvA\n  return fvB }\nexport function c_result_statement(): string { return fvFind(true)(7) + fvFind(false)(7) }`,
  c_fallback: `function fvOr(f?: (n: number) => string): string { const g = f ?? fvB; return g(8) }\nexport function c_fallback(): string { return fvOr() + fvOr(fvA) }`,
  c_lambda_branch: `export function c_lambda_branch(): string { const on = fvA(1) === 'a1'; const f = on ? (n: number) => 'l' + n : fvB; return f(1) }`,
  c_non_null: `export function c_non_null(): string { return fvA!(1) + (fvB)(2) }`,
  // The nearest name wins: each of these is a local that is called like a function of the file.
  c_named_block: `export function c_named_block(): string { if (fvB(1) === 'b1') { const fvA = (n: number) => 'x' + n; return fvRun(fvA) }\n  return fvRun(fvA) }`,
  c_named_loop: `export function c_named_loop(): string { let out = ''; for (const fvA of [fvB, fvB]) out += fvRun(fvA)\n  return out + fvRun(fvA) }`,
  c_named_callback: `export function c_named_callback(): string { return [fvB].map((fvA) => fvRun(fvA)).join(',') + fvRun(fvA) }`,
  c_named_number: `export function c_named_number(): string { return [3, 1, 2].sort((fvA, b) => fvA - b).join(',') }`,
  c_argument: `function fvRun(f: (n: number) => string): string { return f(9) }\nexport function c_argument(): string { return fvRun(fvA) + fvRun(fvB) }`,
}

const SOURCE = TYPES + Object.values(CELLS).join('\n')

describe('a function as a value gives the web result', () => {
  it('no cell is warned', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      for (const [name, source] of Object.entries(CELLS)) expect(emitCorpus(TYPES + source, target).warnings, `${target} ${name}`).toEqual([])
    }
  })

  for (const target of ['swift', 'kotlin'] as const) {
    const run = target === 'swift' ? runSwift : runKotlinLite
    it.runIf(target === 'swift' ? canRunSwift() : canRunKotlinLite())(`${target}: every cell`, () => {
      expect(mismatches(caseNames(SOURCE), runWeb(SOURCE), run(SOURCE))).toEqual([])
    }, 900_000)
  }
})

describe('in a component', () => {
  const APP = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Col = { id: string; f: (n: number) => string; done: () => void }
function label(n: number): string { return 'n' + n }
export function App() {
  const count = signal(0)
  function add() { count.set(count() + 1) }
  const col: Col = { id: 'a', f: label, done: add }
  return (
    <Stack>
      <Text>{col.f(count())}</Text>
      <Button onPress={add}><Text>one</Text></Button>
      <Button onPress={() => { add(); col.done() }}><Text>two</Text></Button>
    </Stack>
  )
}`

  it('Kotlin: a field takes the function, a handler still calls it', () => {
    const { code, warnings } = transform(APP, { target: 'kotlin' })
    expect(warnings).toEqual([])
    expect(code).toContain('Col(id = "a", f = ::label, done = ::add)')
    expect(code).not.toContain('::add()')
    const v = validateKotlin(code)
    if (!v.skipped) expect(v.error ?? '').toBe('')
  }, 300_000)

  it('Swift: a struct with a function in it, at any depth or in a map, is not Codable', () => {
    const { code } = transform(`${TYPES}type FvPlain = { id: string; inner: { n: number } }\nexport function App() { return null }`, { target: 'swift' })
    for (const name of ['FvCol', 'FvBox', 'FvDeep']) expect(code, name).toContain(`struct ${name} {`)
    expect(code).toContain('struct FvPlain: Codable {')
    const v = validateSwiftWithStubs(code)
    if (!v.skipped) expect(v.error ?? '').toBe('')
  }, 300_000)

  it('Kotlin: the same structs are not @Serializable', () => {
    const { code } = transform(`${TYPES}type FvPlain = { id: string; n: number }\nexport function App() { return null }`, { target: 'kotlin' })
    for (const name of ['FvCol', 'FvBox', 'FvDeep']) expect(code, name).not.toMatch(new RegExp(`@Serializable\\s+data class ${name}\\(`))
    expect(code).toMatch(/@Serializable\s+data class FvPlain\(/)
  })
})
