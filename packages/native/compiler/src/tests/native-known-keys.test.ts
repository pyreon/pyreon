// `r['name']` and `r[KEY]` are `r.name` on the web. A native type has fixed fields and no subscript, so a key that is known
// when the code is compiled is written as the field (known-keys.ts); any other key is reported. Beside it: `{}` where a type
// says what it is, and a literal that is given to a `Record`.

import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
const REQUIRED = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

const KEYS = `
type R = { name: string; age: number; nick?: string }
const NAME = 'name'
const AGE = 'age' as const
const FIELDS = { first: 'name', second: 'age' } as const
const FROZEN = Object.freeze({ first: NAME, second: 'age' as const })
const TYPED: { first: 'name' } = { first: 'name' }
const make = (n: number): R => ({ name: 'n' + String(n), age: n })
function maybe(n: number): R | undefined { return n > 0 ? make(n) : undefined }
export function c_a_text(): string { const r = make(1); return r['name'] + String(r['age']) + (r['nick'] ?? 'none') }
export function c_a_constant(): string { const r = make(2); return r[NAME] + String(r[AGE] + 1) }
export function c_a_constant_of_the_function(): string { const key = 'name'; const r = make(3); return r[key] }
export function c_a_constant_in_an_object(): string { const r = make(4); return r[FIELDS.first] + String(r[FIELDS.second] * 2) }
export function c_a_constant_in_a_frozen_object(): string { const r = make(4); const same = FROZEN; return r[same.first] + String(r[FROZEN.second] * 2) + r[TYPED.first] }
export function c_a_name_twice(): string { const NAME = 'age'; const r = make(5); return String(r[NAME]) }
export function c_a_missing_value(): string { return (maybe(0)?.['name'] ?? 'none') + (maybe(6)?.[NAME] ?? 'none') }
export function c_a_missing_field(): string { const r = make(7); return r['nick'] === undefined ? 'none' : r['nick'] }
export function c_a_test_that_leaves(): string { const f = (r: R): string => { if (r['nick'] === undefined) return 'none'; return r['nick'] }; return f(make(1)) + f({ name: 'n', age: 1, nick: 'y' }) }
export function c_a_test_with_a_branch(): string { const f = (r: R): string => { if (r[NAME] !== '' && r['nick'] !== undefined) { return r['nick'] + '!' } return r['name'] }; return f(make(1)) + f({ name: 'n', age: 1, nick: 'y' }) }
export function c_a_test_in_a_value(): string { const f = (r: R): number => r['nick'] !== undefined && r['nick'].length > 1 ? r['nick'].length : 0; return String(f(make(1))) + String(f({ name: 'n', age: 1, nick: 'yes' })) }
export function c_the_same_name_inside(): string { const r = make(1); const ms: Record<string, number>[] = [{ name: 4 }]; return r['name'] + ms.map((r) => String(r['name'] ?? 0)).join() }
export function c_a_write(): string { const r: R = { name: 'n', age: 8 }; r['age'] = 2; r[AGE] += 3; r['age']++; r[NAME] = 'x'; r['nick'] = 'y'; return r.name + String(r.age) + (r.nick ?? 'none') }
export function c_a_row(): string { const rs = [make(3), make(1), make(2)]; return rs.map((r) => r['name']).join() + rs[0]!['name'] + String(rs.filter((r) => r[AGE] > 1).length) }
export function c_a_sort(): string { const rs = [make(3), make(1), make(2)]; return [...rs].sort((a, b) => a['age'] - b[AGE]).map((r) => r.name).join() }
export function c_a_field_in_a_field(): string { const o: { r: R } = { r: { name: 'n', age: 9 } }; o.r[AGE] = 4; return o['r']['name'] + String(o.r['age']) }
export function c_a_name_that_is_no_name(): string { const h: { 'content-type': string } = { 'content-type': 'text' }; return h['content-type'] }
export function c_a_record_keeps_its_key(): string { const m: Record<string, number> = { name: 1 }; m[AGE] = 2; return String(m['name'] ?? 0) + String(m[NAME] ?? 0) + String(m['age'] ?? 0) + String(m['no'] ?? 9) }
export function c_a_list_keeps_its_index(): string { const xs = [1, 2]; return String(xs[1]) + String(xs['length']) }
`

const LITERALS = `
const MAX = 'max'
const LIMITS = { min: 1, max: 9, inner: { unit: 'kg', 'x-y': 'z' } }
const FIXED = { min: 2, max: 8 } as const
const FROZEN = Object.freeze({ min: 3, max: 7 })
const SAME = FIXED
const CHECKED = { min: 4, max: 6 } satisfies Record<string, number>
type Status = 'open' | 'done'
const LABELS: Record<Status, string> = { open: 'Open', done: 'Done' }
function label(status: Status): string { return LABELS[status] ?? '' }
export function c_a_literal(): string { return String(LIMITS['max'] - LIMITS['min']) + String(LIMITS[MAX]) }
export function c_a_literal_in_a_literal(): string { return LIMITS['inner']['unit'] + LIMITS.inner['x-y'] + LIMITS['inner'].unit }
export function c_a_literal_that_stays(): string { return String(FIXED[MAX]) + String(FROZEN['max']) + String(SAME['min']) + String(CHECKED['max']) }
export function c_a_literal_of_the_function(): string { const own = { min: 5, max: 6 }; const MAX = 'min'; return String(own[MAX] + own['max']) }
export function c_a_literal_that_changes(): string { let own = { min: 5, max: 6 }; own = { min: 1, max: 2 }; own['min'] = 7; return String(own['min']) + String(own['max']) }
export function c_a_closure(): string { const own = { step: 2 }; return [1, 2].map((n) => String(n * own['step'] + LIMITS['min'])).join() }
export function c_the_table_of_the_message(): string { return label('open') + label('done') + (LABELS['open'] ?? '') }
export function c_a_record(): string { const all: Record<string, number> = { min: 1 }; const key = ['min', 'no'][0]!; return String(all[key] ?? 0) + String(all['no'] ?? 9) }
`

const EMPTY = `
type O = { a?: number; b?: string }
function first(o: O): number { return o.a ?? 9 }
function given(o: O = {}): string { return o.b ?? 'none' }
function nothing(): O { return {} }
export function c_a_value(): string { const o: O = {}; const before = o.a ?? 9; o.a = 2; return String(before) + String(first(o)) }
export function c_a_second_value(): string { let o: O = { a: 1 }; o = {}; return String(first(o)) }
export function c_an_argument(): string { return String(first({})) + given() + given({ b: 'x' }) }
export function c_a_result(): string { return String(first(nothing())) }
export function c_a_default(): string { const none: O | undefined = [1].length > 3 ? { a: 1 } : undefined; return String(first(none ?? {})) }
export function c_an_element(): string { const os: O[] = [{}, { a: 1 }]; os.push({}); return String(os.length) + String(os.map(first).join()) }
export function c_a_record(): string { let r: Record<string, number> = { a: 1 }; r = {}; r['b'] = 2; return String(r['a'] ?? 0) + String(r['b'] ?? 0) }
export function c_a_record_with_entries(): string { let r: Record<string, number> = {}; r = { a: 1, b: 2 }; return String(r['a'] ?? 0) + String(r['b'] ?? 0) }
function orEmpty(q?: Record<string, number>): number { const r = q ?? {}; return r['a'] ?? 7 }
export function c_a_default_record(): string { const q: Record<string, number> = { a: 1 }; return String(orEmpty()) + String(orEmpty(q)) }
`

const CORPORA = { KEYS, LITERALS, EMPTY }
const swift = canRunSwift()
const kotlin = canRunKotlinLite()

describe.each(Object.entries(CORPORA))('the web and native agree: %s', (_name, source) => {
  const names = caseNames(source)
  const web = runWeb(source)

  it.each(TARGETS)('%s: nothing is reported', (target) => {
    expect(transform(source, { target }).warnings).toEqual([])
  })

  it.runIf(swift || REQUIRED)('Swift', () => {
    expect(mismatches(names, web, runSwift(source))).toEqual([])
  }, 300_000)

  it.runIf(kotlin || REQUIRED)('Kotlin', () => {
    expect(mismatches(names, web, runKotlinLite(source))).toEqual([])
  }, 300_000)
})

describe.each(TARGETS)('a key and an empty object: %s', (target) => {
  const emit = (source: string) => transform(source, { target, filename: 'input.tsx' })
  const app = (view: string, more = '') => `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
type R = { name: string; age: number }
const KEY = 'name'
export function App(props: { row: R${more} }) { const r = signal<R>({ name: 'a', age: 1 }); return <Stack>${view}</Stack> }`

  it('the field of a signal and of a prop', () => {
    const { code, warnings } = emit(app("<Text>{r()[KEY]}</Text><Text>{r()['name']}</Text><Text>{props.row[KEY]}</Text><Text>{props['row'].name}</Text>"))
    expect(warnings).toEqual([])
    expect(code).not.toContain('[')
  })

  it('a row of the view: its key, a test that leaves, a test in the view', () => {
    const { code, warnings } = emit(`import { For, Stack, Text } from '@pyreon/primitives'
type Row = { id: string; nick?: string }
export function App(props: { rows: Row[]; row: Row }) {
  return <Stack>{props.row['nick'] === undefined ? null : <Text>{props.row['nick']}</Text>}<For each={props.rows} by={(row) => row['id']}>{(row) => { if (row['nick'] === undefined) return <Text>x</Text>; return <Text>{row['nick']}</Text> }}</For></Stack>
}`)
    expect(warnings).toEqual([])
    expect(code).toContain(target === 'swift' ? 'ForEach(rows, id: \\.id)' : 'items(rows, key = { it.id })')
    expect(code).not.toContain('row.nick}')
    expect(code).not.toContain('["')
  })

  // The code of `r['name']` is the code of `r.name`, also where the compiler reads more than the value.
  it.each([
    ['a field that the user edits', "<TextField value={r()['name']} onChangeText={(v) => r.set({ ...r(), ['name']: v })} />"],
    ['a change of a copy', "<Press onPress={() => r.update((v) => ({ ...v, ['age']: v['age'] + 1 }))}><Text>{r()['age']}</Text></Press>"],
    ['a condition', "{r()['age'] > 1 ? <Text>{r()[KEY]}</Text> : <Text>{`${r()['name']}!`}</Text>}"],
    ['the rows of a list', "<For each={props.rows.filter((x) => x['age'] > 1)} by={(x) => x[KEY]}>{(x) => <Text>{x[KEY]}{x['age'] + 1}</Text>}</For>"],
    ['a function of the props', "<Press onPress={() => props['onPick'](r()['name'])}><Text>a</Text></Press>"],
  ])('%s', (_what, view) => {
    const source = app(view, '; rows: R[]; onPick: (name: string) => void').replace('{ Stack, Text }', '{ For, Press, Stack, Text, TextField }')
    const named = source.replace(/\[(?:'(\w+)'|KEY)\](:?)/g, (_all, name = 'name', colon) => (colon === ':' ? `${name}:` : `.${name}`))
    expect(named).not.toMatch(/\['|\[KEY/)
    expect(emit(source)).toEqual(emit(named))
  })

  it.each([
    ['a constant', "const LABELS = { open: 'Open', done: 'Done' }"],
    ['a constant that stays', "const LABELS = { open: 'Open', done: 'Done' } as const"],
    ['a field of a constant', "const ALL = { en: { open: 'Open', done: 'Done' } }\nconst LABELS = ALL.en"],
  ])('a literal that is read with a key of the app is reported once: %s', (_what, labels) => {
    const { warnings } = emit(`type K = 'open' | 'done'\n${labels}\nexport function f(k: K, other: K): string { return LABELS[k] + LABELS[other] }`)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('with a key that is not known when this file is compiled (`r[key]`)')
    expect(warnings[0]).toContain('`Record<string, T>` and read it with a fallback')
  })

  it.each([
    ['a type that somebody wrote', "const L: Record<string, number> = { a: 1 }"],
    ['a cast', "const L = { a: 1 } as Record<string, number>"],
    ['a spread', "const more = { b: 2 }\nconst L = { a: 1, ...more }"],
    ['a key that the app makes', "const L = { a: 1, [String(Math.random())]: 2 }"],
    ['names that stand for each other', "const L = M\nconst M = L"],
    ['a list', 'const L = [1, 2]'],
  ])('it is no literal with known fields: %s', (_what, literal) => {
    const { code, warnings } = emit(`${literal}\nexport function f(): number { return L['a'] ?? 0 }`)
    expect(code).toContain('"a"')
    expect(code).not.toMatch(/\bL\.a\b/)
    expect(warnings.join('\n')).not.toContain('A value with fixed fields')
  })

  it.each([
    ['a union', "k: 'name' | 'age'"],
    ['a text', 'k: string'],
  ])('%s as the key is reported once', (_name, key) => {
    const { warnings } = emit(`type R = { name: string; age: number }\nexport function f(r: R, ${key}): string { return String(r[k]) + String(r[k]) }`)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain("with a key that is not known when this file is compiled (`r[key]`)")
    expect(warnings[0]).toContain('Name the field')
  })

  it('a key of a comparator that is only known when the app runs is reported', () => {
    const { warnings } = emit("type R = { name: string; age: number }\nexport function f(rs: R[], by: 'age'): string { return [...rs].sort((a, b) => a[by] - b[by]).map((r) => r.name).join() }")
    expect(warnings).toHaveLength(1)
  })

  it('a key that is written again is not known', () => {
    const { warnings } = emit("type R = { name: string; age: number }\nexport function f(r: R): string { let k: 'name' | 'age' = 'name'; k = 'age'; return String(r[k]) }")
    expect(warnings).toHaveLength(1)
  })

  // A `const` holds the same object for ever, and a field of it can be written: here, through another name, in a function.
  it.each([
    ["const F: { a: 'name' | 'nick' } = { a: 'name' }", 'F'],
    ["const F = { a: 'name' as 'name' | 'nick' }", 'F'],
    ["const F = { a: 'name' } as { a: 'name' | 'nick' }", 'F'],
    ["const F = { a: 'name' } as const; const G: { a: 'name' | 'nick' } = F", 'G'],
    ["const F: { a: 'name' | 'nick' } = { a: 'name' } as const", 'F'],
  ])('a field of an object that can be written is not a known key: %s', (object, name) => {
    const { code, warnings } = emit(`type R = { name: string; nick: string }\n${object}\nexport function f(r: R): string { ${name}.a = 'nick'; return r[${name}.a] }`)
    expect(warnings.join('\n')).toContain('with a key that is not known when this file is compiled (`r[key]`)')
    expect(code).not.toContain('r.name')
  })

  it('names that stand for each other have no value', () => {
    const { warnings } = emit(`type R = { name: string }
const a: string = b
const b: string = a
const F = { k: G.k } as const
const G = { k: F.k } as const
export function f(r: R): string { return String((r as any)[a]) + String((r as any)[F.k]) }`)
    expect(warnings.join('\n')).toContain('with a key that is not known when this file is compiled (`r[key]`)')
  })

  it.each([
    ['the arguments of a comparator', "export function f(rows: Record<string, number>[]): number { return rows.slice().sort((x, y) => (x['count'] ?? 0) - (y['count'] ?? 0)).length }", 'x["count"]'],
    ['an element of a list of objects', "export function f(h: { r: Record<string, number> }[]): number { return h[0]!.r['count'] ?? 0 }", 'r["count"]'],
    ['a value of no type', "export function f(rows: any): string { return String(rows['count']) }", 'rows["count"]'],
  ])('a record whose type is not known at the read keeps its key: %s', (_what, source, read) => {
    expect(emit(source).code).toContain(read)
  })

  it('a key that no field has is named', () => {
    const { warnings } = emit("type R = { name: string }\nexport function f(r: R): string { return String((r as any)['nope']) }")
    expect(warnings.join()).toContain("with 'nope', a key its type does not have")
  })

  it('`{}` with nothing that says what it is keeps its message, once', () => {
    const { warnings } = emit('export function f(): number { const a = {}; const b = {}; return a === b ? 1 : 0 }')
    expect(warnings.filter((w) => w.includes('EMPTY object literal'))).toHaveLength(1)
  })
})
