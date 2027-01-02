// `r['name']` and `r[KEY]` are `r.name` on the web. A native type has fixed fields and no subscript, so a key that is known
// when the code is compiled is written as the field (known-keys.ts); any other key is reported. Beside it: `{}` where a type
// says what it is, and a literal that is given to a `Record`.

import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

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
export function c_the_same_name_in_a_loop(): string { const r = make(1); const ms: Record<string, number>[] = [{ name: 4 }, { age: 5 }]; if (r['nick'] !== undefined) return 'nick'; let out = r['name']; for (const r of ms) out += String(r['name'] ?? 0); return out + r['name'] }
export function c_the_same_name_in_a_block(): string { const r = make(1); const ms: Record<string, number>[] = [{ name: 4 }]; if (r['nick'] !== undefined) return 'nick'; let out = r['name']; if (r['age'] > 0) { const r: Record<string, number> = ms[0]!; out += String(r['name'] ?? 0) + String(r['nick'] ?? 9) } return out + r['name'] }
export function c_a_variable_of_a_block(): string { const rs = [make(3), make(1)]; let out = ''; for (let i = 0; i < rs.length; i++) { const row = rs[i]!; out += row['name']; if (row[AGE] > 1) { const other = make(2); out += other['name'] + String(other[AGE] + row[AGE]) } } return out }
export function c_a_variable_of_a_try(): string { try { const row = make(6); const more = [row].map((one) => one['name'] + row['name']); return more.join() + String(row[AGE]) } catch (e) { return 'no' } }
export function c_a_parameter_with_the_name(): string { const f = (r: R): string => { let out = ''; if (r['age'] > 0) { const r: Record<string, number> = { name: 7 }; const key = ['name', 'no'][0]!; out = String(r['name'] ?? 0) + String(r[key] ?? 0) } return out + r['name'] }; return f(make(1)) }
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
type Job = { status: Status }
const ALL: Status[] = ['open', 'done']
function label(status: Status): string { return LABELS[status] ?? '' }
export function c_a_literal(): string { return String(LIMITS['max'] - LIMITS['min']) + String(LIMITS[MAX]) }
export function c_a_literal_in_a_literal(): string { return LIMITS['inner']['unit'] + LIMITS.inner['x-y'] + LIMITS['inner'].unit }
export function c_a_literal_that_stays(): string { return String(FIXED[MAX]) + String(FROZEN['max']) + String(SAME['min']) + String(CHECKED['max']) }
export function c_a_literal_of_the_function(): string { const own = { min: 5, max: 6 }; const MAX = 'min'; return String(own[MAX] + own['max']) }
export function c_a_literal_that_changes(): string { let own = { min: 5, max: 6 }; own = { min: 1, max: 2 }; own['min'] = 7; return String(own['min']) + String(own['max']) }
export function c_a_closure(): string { const own = { step: 2 }; return [1, 2].map((n) => String(n * own['step'] + LIMITS['min'])).join() }
export function c_the_table_of_the_message(): string { return label('open') + label('done') + (LABELS['open'] ?? '') }
export function c_the_table_by_a_field(): string { const jobs: Job[] = [{ status: 'done' }, { status: 'open' }]; return jobs.map((job) => LABELS[job.status] ?? '').join() + ALL.map((one) => LABELS[one] ?? '').join() }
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
export function c_an_element(): string { const os: O[] = [{}, { a: 1 }]; os.push({}); const rs: Record<string, number>[] = []; rs.push({}); rs.push({}); rs[1]!['a'] = 3; const ts: Record<string, number>[] = [{}, { a: 4 }]; ts.push({}); return String(os.length) + String(os.map(first).join()) + rs.concat(ts).map((r) => String(r['a'] ?? 0)).join() }
export function c_added_in_a_choice(): string { const n = [1, 2].length; const rs: Record<string, number>[] = []; rs.push(n > 1 ? { a: 2 } : {}, n > 2 ? { a: 1 } : ({})); const os: O[] = []; os.push(n > 1 ? { a: 3 } : {}); return rs.map((r) => String(r['a'] ?? 0)).join() + os.map(first).join() }
export function c_added_in_a_list(): string { const ls: Record<string, number>[][] = []; ls.push([{ a: 2 }], [{}]); ls.push([{ x: 1 }, {}]); return ls.map((rs) => rs.map((r) => String(r['a'] ?? 0)).join('+')).join() }
export function c_a_choice(): string { const n = [1, 2].length; const o: O = n > 1 ? {} : { a: 1 }; const r: Record<string, number> = n > 1 ? { b: n } : {}; const no: Record<string, number> = n > 2 ? { b: 1 } : {}; return String(first(o)) + String(r['b'] ?? 0) + String(no['b'] ?? 0) }
export function c_a_record(): string { let r: Record<string, number> = { a: 1 }; r = {}; r['b'] = 2; return String(r['a'] ?? 0) + String(r['b'] ?? 0) }
export function c_a_record_with_entries(): string { let r: Record<string, number> = {}; r = { a: 1, b: 2 }; return String(r['a'] ?? 0) + String(r['b'] ?? 0) }
function orEmpty(q?: Record<string, number>): number { const r = q ?? {}; return r['a'] ?? 7 }
export function c_a_default_record(): string { const q: Record<string, number> = { a: 1 }; return String(orEmpty()) + String(orEmpty(q)) }
`

// `count` in Swift and `size` in Kotlin are members of a record too. Here the literal of a `Record` has the fields of a `Both`.
const TWINS = `
interface Both { count: number; size: number }
type Counts = Record<string, number>
const both: Both = { count: 8, size: 9 }
const TOP: Counts = { count: 5, size: 6 }
export function c_a_constant(): string { const d: Counts = { count: 5, size: 6 }; return String(d['count'] ?? 9) + String(d['size']) + String(d['no'] ?? 0) + String(both['count']) + String(TOP['count'] ?? 0) + String(TOP['size'] ?? 0) }
export function c_a_variable(): string { let d: Record<string, number> = { count: 5, size: 6 }; d['count'] = 7; d['x'] = 1; const was = String(d['count'] ?? 9) + String(d['x'] ?? 0); d = { count: 1, size: 2 }; return was + String(d['size'] ?? 9) }
export function c_a_list(): string { const ds: Counts[] = [{ count: 5, size: 6 }]; let out = String(ds[0]!['count'] ?? 9) + ds.map((d) => String(d['size'] ?? 9)).join(); for (const d of ds) out += String(d['count'] ?? 9); return out }
export function c_a_list_of_lists(): string { const all: Counts[][] = [[{ count: 5, size: 6 }], []]; return all.map((ds) => ds.map((d) => String(d['count'] ?? 9)).join()).join('|') }
export function c_a_choice(): string { const n = TOP['x'] ?? 1; const d: Counts = (n > 0 ? { count: 5, size: 6 } : { count: 7, size: 8 }); const e: Counts = n > 1 ? { count: 5, size: 6 } : n > 0 ? { count: 1, size: 2 } : {}; const ds: Counts[] = n > 0 ? [{ count: 3, size: 4 }] : []; return String(d['count'] ?? 9) + String(e['size'] ?? 9) + String(ds[0]!['size'] ?? 9) }
export function c_in_an_object(): string { const held: { d: Counts; ds: Counts[] } = { d: { count: 5, size: 6 }, ds: [{ count: 7, size: 8 }] }; const d = held.d; return String(held.d['count'] ?? 9) + String(d['size'] ?? 9) + String(held.ds[0]!['count'] ?? 9) }
`

// The same with a null, which the binding keeps.
const NULLS = `
interface Both { count: number; size: number }
type Counts = Record<string, number>
const both: Both = { count: 8, size: 9 }
function some(): Counts { return { count: 5, size: 6 } }
function maybe(yes: boolean): Counts | undefined { return yes ? some() : undefined }
function rows(yes: boolean): Counts[] | undefined { return yes ? [some()] : undefined }
export function c_a_record(): string { const n = both.count; const d: Counts | null = n > 1 ? { count: 5, size: 6 } : null; const no: Counts | null = n > 9 ? { count: 5, size: 6 } : null; if (d === null) return 'none'; return String(d['count'] ?? 9) + String(d['x'] ?? 9) + (no === null ? 'n' : String(no['size'] ?? 9)) }
export function c_a_spread(): string { const n = both.count; const d: Counts | null = n > 1 ? { ...some(), z: 1 } : null; if (d === null) return 'none'; return String(d['z'] ?? 9) + String(d['size'] ?? 9) }
export function c_a_list(): string { const n = both.count; const ds: Counts[] | undefined = n > 1 ? [some()] : undefined; if (!ds) return 'none'; return String(ds.length) + String(ds[0]!['count'] ?? 9) }
export function c_a_list_of_literals(): string { const n = both.count; const ds: Counts[] | undefined = n > 1 ? [{ count: 5, size: 6 }] : undefined; const one: Counts = ({ count: 3, size: 4 }); const more: Counts[] = ([{ count: 3, size: 4 }]); if (ds === undefined) return 'none'; return String(ds[0]!['count'] ?? 9) + String(one['count'] ?? 9) + String(more[0]!['size'] ?? 9) }
export function c_declared_with_a_null(): string { const d: Counts | undefined = { x: 1 }; const e = d ?? some(); const ds: Counts[] | undefined = [{ count: 1 }, {}]; const none: Counts | null = {}; let w: Counts | null = { x: 1 }; w = { x: 2 }; let gone: Counts | null = { x: 1 }; if (both.count > 1) gone = null; return String(d['x'] ?? 9) + String(e['x'] ?? 9) + String(ds.length) + String(none['x'] ?? 9) + String(w['x'] ?? 9) + (gone === null ? 'n' : 'y') }
export function c_no_list(): string { const n = both.count; const ds: Counts[] | undefined = n > 9 ? [some()] : undefined; return (ds ? 'yes' : 'no') + String(ds?.length ?? 7) + String((ds ?? []).length) + (ds === undefined ? 'n' : String(ds.length)) }
export function c_from_a_function(): string { const n = both.count; const d: Counts | undefined = n > 9 ? { count: 1, size: 2 } : maybe(true); const ds: Counts[] | undefined = n > 9 ? [] : (n > 8 ? [some()] : rows(false)); if (d === undefined) return 'none'; return String(d['count'] ?? 9) + (ds === undefined ? 'n' : String(ds.length)) }
export function c_a_variable(): string { const n = both.count; let d: Counts | null = n > 1 ? { ...some() } : null; const was = d === null ? 'n' : String(d['count'] ?? 9); d = n > 1 ? null : some(); return was + (d === null ? 'n' : 'y') }
`

// A literal that goes to a `Record` is one, also where a type of the file (`One`) has its fields.
const PLACES = `
interface One { a: number }
type Counts = Record<string, number>
const ones: One[] = [{ a: 9 }]
function sum(ds: Counts[]): string { return ds.map((d) => String(d['a'] ?? 0) + String(d['x'] ?? 0)).join() }
export function c_added(): string { const ds: Counts[] = [{ a: 1 }]; ds.push({ a: 2 }); ds.unshift({ x: 3 }, {}); return sum(ds) }
export function c_written(): string { const ds: Counts[] = [{ a: 1 }, { a: 2 }]; ds[0] = { a: 4 }; let d: Counts = { a: 1 }; d = { a: 5 }; return sum(ds) + sum([d]) }
export function c_a_new_list(): string { let ds: Counts[] = [{ a: 1 }]; ds = [{ a: 2 }]; const more: Counts[] = [...ds, { a: 5 }, { x: 6 }]; return sum(ds) + sum(more) }
export function c_a_default(): string { const none: Counts[] | undefined = ones.length > 3 ? [{ a: 1 }] : undefined; return sum(none ?? [{ a: 6 }]) }
export function c_a_choice(): string { const n = ones[0]!.a; let d: Counts = { x: 1 }; d = n > 1 ? { a: 8 } : {}; return sum([d]) + String(ones[0]!['a']) }
`

// One name for a value with fields and for a `Record` inside.
const NAMES = `
type Tally = { count: number; size: number; keys: string }
type Counts = Record<string, number>
const TOP: Tally = { count: 7, size: 8, keys: 'top' }
const tally = (n: number): Tally => ({ count: n, size: n * 2, keys: 'k' + String(n) })
const counts = (n: number): Counts => ({ count: n, x: 1, y: 2 })
export function c_a_function_of_mine(): string { const r = tally(7); const run = (f: (r: Counts) => string): string => f(counts(3)); return run((r) => String(r['count'] ?? 0) + String(r['size'] ?? 5)) + String(r['count']) + r['keys'] }
export function c_a_name_from_the_top(): string { const one: Counts = { x: 1 }; const run = (f: (r: Counts) => string): string => f(one); return run((TOP) => String(TOP['count'] ?? 0) + String(TOP['size'] ?? 5)) + String(TOP['count']) }
export function c_a_key_of_the_app(): string { const r = tally(7); const k = ['x', 'no'][0]!; const run = (f: (r: Counts) => string): string => f(counts(3)); const all = (f: (r: number[]) => string): string => f([4, 5]); return run((r) => String(r[k] ?? 0)) + all((r) => String(r[1])) + r['keys'] }
export function c_a_block(): string { const r = tally(7); let out = ''; if (r['size'] > 0) { const r = counts(3); out += String(r['count'] ?? 0) + String(r['size'] ?? 5) } for (const TOP of [counts(4)]) out += String(TOP['count'] ?? 0) + String(TOP['size'] ?? 5); return out + String(r['size']) + String(TOP['size']) }
export function c_a_written_type(): string { const r = tally(7); const show = (r: Counts): string => String(r['count'] ?? 9); return show(counts(4)) + r['keys'] }
export function c_a_sort(): string { const a = tally(7); const all: Counts[] = [counts(5), { count: 2 }]; return [...all].sort((a, b) => (a['count'] ?? 0) - (b['count'] ?? 0) + (a['size'] ?? 0)).map((b) => String(b['count'] ?? 0) + String(b['size'] ?? 5)).join() + a['keys'] }
export function c_a_sort_with_types(): string { const a = tally(7); return [counts(5), counts(2)].sort((a: Counts, b: Counts) => (a['count'] ?? 0) - (b['count'] ?? 0)).map((a) => String(a['count'] ?? 0)).join() + a['keys'] }
export function c_a_sum(): string { const r = tally(7); const n = tally(1); return String([counts(1), counts(2)].reduce((n, r) => n + (r['count'] ?? 0), 0)) + r['keys'] + n['keys'] }
export function c_a_map_from_a_list(): string { const r = tally(7); const all = new Map(['a', 'b'].map((r) => [r, r.length])); const more = new Map([counts(4)].map((r) => ['n' + String(r['count'] ?? 0), r['x'] ?? 0])); return String(all.get('b') ?? 0) + String(more.get('n4') ?? 0) + r['keys'] }
export function c_a_row_and_its_list(): string { const all = [tally(1), tally(2)]; const r = all[0]!; const run = (f: (r: Counts) => string): string => f(counts(3)); return all.map((r) => r['keys'] + run((r) => String(r['count'] ?? 0))).join() + String(r['count']) }
export function c_rows_of_rows(): string { const r = counts(8); return [[tally(1)], [tally(2), tally(3)]].map((r) => r.map((r) => r['keys'] + String(r['count'])).join('+')).join() + String(r['count'] ?? 0) }
export function c_twice_and_a_written_type(): string { const r = tally(7); let out = ''; if (r['count'] > 0) { const r = tally(1); out += r['keys'] } const show = (r: Counts): string => { if (r['x'] === undefined) return 'no'; return String(r['count'] ?? 0) + String(r['size'] ?? 5) }; return out + show(counts(3)) + String(r['count']) }
export function c_a_variable_of_the_callback(): string { const r = tally(7); return [counts(3)].map((one) => { const r = one; return String(r['count'] ?? 0) + String(one['x'] ?? 0) }).join() + r['keys'] }
`

const CORPORA = { KEYS, TWINS, NULLS, PLACES, NAMES, LITERALS, EMPTY }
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

// On Android the items of a list and what is pushed later have one type, as they have without a second type for them.
it('a list of a type of the file whose literals have the fields of another one', () => {
  const { code } = transform(`interface One { a: number }
interface O { a?: number; b?: string }
export function f(): number { const os: O[] = [{ a: 1 }]; os.push({ a: 2 }); return os.length }`, { target: 'kotlin' })
  expect(code).toContain('mutableListOf(One(a = 1L))')
  expect(code).toContain('os.add(One(a = 2L))')
})

// Kotlin has no form of such a callback when its types are not written, and says so.
it('a name that a function has twice, and a callback that ends early: the brackets stay in Swift', () => {
  const { code, warnings } = transform(`type Tally = { count: number; keys: string }
type Counts = Record<string, number>
const run = (f: (r: Counts) => string): string => f({ count: 3 })
export function f(tally: Tally): string {
  const r = tally
  let out = ''
  for (const r of [tally]) out += r['keys']
  return out + r['keys'] + run((r) => { if (r['x'] === undefined) return 'no'; return String(r['count'] ?? 0) })
}`, { target: 'swift' })
  expect(warnings).toEqual([])
  expect(code.match(/r\["(?:x|count)"\]/g)).toHaveLength(2)
  expect(code.match(/r\.(?:keys|count)/g)).toEqual(['r.keys', 'r.keys'])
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

  it('a row with the name of a value outside, that is one of the rows', () => {
    const { code, warnings } = emit(`import { For, Stack, Text } from '@pyreon/primitives'
type Row = { id: string; nick: string }
export function App(props: { rows: Row[] }) {
  const all = props.rows
  const row = all[0]!
  return <Stack><Text>{row['nick']}</Text><For each={all} by={(row) => row['id']}>{(row) => <Text>{row['nick']}</Text>}</For></Stack>
}`)
    expect(warnings).toEqual([])
    expect(code).not.toContain('["')
  })

  it('a `Record` of a component whose literal has the fields of a type of the file', () => {
    const { code, warnings } = emit(`import { Stack, Text } from '@pyreon/primitives'
interface Tally { count: number }
type Counts = Record<string, number>
export function App(props: { on: boolean; tally: Tally }) {
  const one: Counts = { count: 5 }
  const rows: Counts[] = [{ count: 5 }]
  const chosen: Counts = props.on ? { count: 5 } : {}
  return <Stack><Text>{one['count'] ?? 9}</Text><Text>{rows[0]!['count'] ?? 9}</Text><Text>{chosen['count'] ?? 9}</Text><Text>{props.tally['count']}</Text></Stack>
}`)
    expect(warnings).toEqual([])
    expect(code.match(/\["count"\]/g)).toHaveLength(3)
    expect(code.match(/tally\.count/g)).toHaveLength(1)
    const result = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
    expect(result.ok, result.error).toBe(true)
  })

  it('a `Record` of a component that can be null', () => {
    const { code, warnings } = emit(`import { Stack, Text } from '@pyreon/primitives'
interface Tally { count: number }
type Counts = Record<string, number>
export function App(props: { on: boolean; tally: Tally }) {
  const one: Counts | null = props.on ? { count: 5 } : null
  const rows: Counts[] | undefined = props.on ? [{ count: 5 }] : undefined
  return <Stack><Text>{one === null ? 'none' : String(one['count'] ?? 9)}</Text><Text>{rows === undefined ? 'none' : String(rows[0]!['count'] ?? 9)}</Text><Text>{rows?.length ?? 0}</Text></Stack>
}`)
    expect(warnings).toEqual([])
    const result = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
    expect(result.ok, result.error).toBe(true)
  })

  // The code of `r['name']` is the code of `r.name`, also where the compiler reads more than the value.
  it.each([
    ['a field that the user edits', "<TextField value={r()['name']} onChangeText={(v) => r.set({ ...r(), ['name']: v })} />"],
    ['a change of a copy', "<Press onPress={() => r.update((v) => ({ ...v, ['age']: v['age'] + 1 }))}><Text>{r()['age']}</Text></Press>"],
    ['a condition', "{r()['age'] > 1 ? <Text>{r()[KEY]}</Text> : <Text>{`${r()['name']}!`}</Text>}"],
    ['the rows of a list', "<For each={props.rows.filter((x) => x['age'] > 1)} by={(x) => x[KEY]}>{(x) => <Text>{x[KEY]}{x['age'] + 1}</Text>}</For>"],
    ['a variable of a row', "<For each={props.rows} by={(x) => x[KEY]}>{(x) => { const y = x; return <Text>{y['age']}{y[KEY]}</Text> }}</For>"],
    ['the oldest row', "<Text>{props.rows.reduce((a, b) => (a['age'] > b['age'] ? a : b))['name']}</Text>"],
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
    expect(warnings[0]).toContain('`LABELS[key]` reads or writes a value with fixed fields with a key that is not known when this file is compiled')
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
    expect(warnings.join('\n')).not.toContain('a value with fixed fields')
  })

  it.each([
    ['a union', "k: 'name' | 'age'"],
    ['a text', 'k: string'],
  ])('%s as the key is reported once', (_name, key) => {
    const { warnings } = emit(`type R = { name: string; age: number }\nexport function f(r: R, ${key}): string { return String(r[k]) + String(r[k]) }`)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('with a key that is not known when this file is compiled')
    expect(warnings[0]).toContain('Name the field')
  })

  it('a key of the app on a variable of a block is reported, and a `Record` of the same name as a parameter is not', () => {
    const block = (type: string, value: string) => emit(`type R = { name: string; age: number }\nexport function f(r: R, all: R[], k: 'name' | 'age'): string { let out = r.name; for (const one of all) { const ${type} = ${value}; out += String(r[k]) } return out }`)
    expect(block('r', 'one').warnings).toHaveLength(1)
    expect(block('r', 'one').warnings[0]).toContain('is not known when this file is compiled')
    expect(block('r: Record<string, number>', '{ name: one.age }').warnings).toEqual([])
  })

  it('a key of a comparator that is only known when the app runs is reported', () => {
    const { warnings } = emit("type R = { name: string; age: number }\nexport function f(rs: R[], by: 'age'): string { return [...rs].sort((a, b) => a[by] - b[by]).map((r) => r.name).join() }")
    expect(warnings).toHaveLength(2)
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
    expect(warnings.join('\n')).toContain('with a key that is not known when this file is compiled')
    expect(code).not.toContain('r.name')
  })

  it('names that stand for each other have no value', () => {
    const { warnings } = emit(`type R = { name: string }
const a: string = b
const b: string = a
const F = { k: G.k } as const
const G = { k: F.k } as const
export function f(r: R): string { return String((r as any)[a]) + String((r as any)[F.k]) }`)
    expect(warnings.join('\n')).toContain('with a key that is not known when this file is compiled')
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

  it('the key of a row that is only known when the app runs is reported', () => {
    const { warnings } = emit(app('<For each={props.rows} by={(x) => x[props.by]}>{(x) => <Text>{x.name}</Text>}</For>', "; rows: R[]; by: 'name'").replace('props.by', "['name', 'age'][0]! as 'name'").replace('{ Stack, Text }', '{ For, Stack, Text }'))
    expect(warnings.filter((w) => w.includes('fixed fields'))).toEqual([expect.stringContaining('`x[key]` reads or writes a value with fixed fields')])
  })

  it('a variable of a callback that nobody knows the type of: what comes from the parameter keeps its brackets', () => {
    const { code, warnings } = emit(`type Tally = { count: number }\ntype Counts = Record<string, number>
export function f(one: Tally): string { const run = (g: (r: Counts) => string): string => g({ count: 1 }); return run((r) => { const one = r; return String(one['count'] ?? 0) }) + String(one['count']) }`)
    expect(warnings.filter((w) => w.includes('fixed fields'))).toEqual([])
    expect(code.match(/one\.count/g)).toHaveLength(1)
  })

  it('each value that is read with a key of the app is named', () => {
    const { warnings } = emit("type R = { name: string; age: number }\nexport function f(r: R, all: { one: R }, k: 'name' | 'age'): string { return String(r[k]) + String(all.one[k]) }")
    expect(warnings.map((w) => w.slice(0, w.indexOf(' ')))).toEqual(['`r[key]`', '`all.one[key]`'])
  })
})
