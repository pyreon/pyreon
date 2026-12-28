// Records keyed by, or holding, a string union, and the aliases that name such types, against the web (#5022, #5017).
// - `Record<Union, V>` is keyed by the enum on both targets, so its LITERAL's keys must be the enum's cases: reads by
//   index already were, and with String keys in the literal neither side of the pair compiled (Kotlin compiled the
//   literal and its string reads before the reads became cases).
// - A conditional value keeps the enum of the position it is written into through its condition's own comparison.
// - `{ ...r, b: v }` over a record is a map built part by part. The struct lowering it took before wrote `.b`.
// - An alias that is neither an enum, a struct nor a function (`type Ids = string[]`) is read as its body; Swift was
//   given its bare name, which nothing declares.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { canRunKotlin, canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin } from './first-party-plugins'

const TYPES = `type Mode = 'a' | 'b-x'
type V = 'plain' | 'list-view'
const COUNTS: Record<Mode, number> = { a: 1, 'b-x': 2 }
const FROZEN = Object.freeze(['a', 'b-x'] as const)
type Frozen = (typeof FROZEN)[number]
const SATISFIED = ['en', 'pt-BR'] as const satisfies readonly string[]
type Loc = (typeof SATISFIED)[number]
type MaybeLoc = (typeof SATISFIED)[number] | 'other'
type Id = string
type Ids = Id[]
type Next = Id | null
type Scores = Record<Id, number>
interface Item { id: Id; tags: Ids; next: Next }
type ItemId = Item['id']
function at(k: Mode): number { return COUNTS[k] ?? 0 }
function raise(c: Record<Mode, number>): Record<Mode, number> { return { ...c, 'b-x': 7 } }
function take(v: V): string { return v }
function pick(s: string): string { return take(s === 'plain' ? 'list-view' : 'plain') }
function first(xs: Ids): ItemId { return xs[0] ?? 'none' }
function sum(s: Scores): number { return (s['a'] ?? 0) + (s['b'] ?? 0) }
function nameOf(m: Frozen): string { return m === 'b-x' ? 'B' : 'A' }
function greet(l: Loc): string { return l === 'en' ? 'Hi' : 'Oi' }
function other(l: MaybeLoc): string { return l === 'other' ? 'other' : 'known' }
`

const RUN = `${TYPES}export function c_key_local(): string { const c: Record<Mode, number> = { a: 1, 'b-x': 2 }; return String(c['b-x'] === 2) }
export function c_key_module(): string { return \`\${COUNTS['b-x']}/\${at('a')}\` }
export function c_key_variable(): string { const c: Record<Mode, number> = { a: 1, 'b-x': 2 }; const k: Mode = 'b-x'; return \`n=\${c[k]}\` }
export function c_key_write(): string { const c: Record<Mode, number> = { a: 1, 'b-x': 2 }; c['b-x'] = 5; return \`\${c['b-x']}\` }
export function c_key_and_value(): string { const c: Record<Mode, V> = { a: 'list-view', 'b-x': 'plain' }; return \`\${c['a']}\${c['b-x']}\` }
export function c_value_conditional(): string { const r: Record<string, V> = {}; const n = 2; r['a'] = n > 1 ? 'plain' : 'list-view'; return \`\${r['a']}\` }
export function c_value_conditional_equal(): string { const r: Record<string, V> = {}; const on = 'x' + 1; r['a'] = on === 'x1' ? 'list-view' : 'plain'; return \`\${r['a']}\` }
export function c_argument_conditional(): string { return pick('plain') + pick('list-view') }
export function c_spread_union_key(): string { const c: Record<Mode, number> = { a: 1, 'b-x': 2 }; const d = raise(c); return \`\${d['b-x']}\${d['a']}\${c['b-x']}\` }
export function c_alias_plain(): string { const t: Item = { id: 'i', tags: ['x', 'y'], next: null }; return first(t.tags) + (t.next ?? 'n') + String(sum({ a: 1, b: 2 })) }
export function c_alias_frozen(): string { return FROZEN.map((m) => nameOf(m)).join(',') }
export function c_alias_satisfies(): string { return greet('en') + greet('pt-BR') + other('other') + other('en') }
`

// `Object.keys` and `Object.values` read the keys through the runtime's `PyreonJson.kt`, which only the full Kotlin runner compiles.
const KEYS = `${TYPES}function keys(extra?: Record<string, number>): string { const m: Record<string, number> = { k: 1, ...extra }; return Object.keys(m).join(',') }
export function c_spread_add(): string { const r: Record<string, V> = { a: 'plain' }; const s: Record<string, V> = { ...r, b: 'list-view' }; return \`\${s['a']},\${s['b']},\${Object.keys(r).length}\` }
export function c_spread_order(): string { const a: Record<string, number> = { x: 1, y: 2 }; const b: Record<string, number> = { y: 5, z: 6 }; const m: Record<string, number> = { q: 0, ...a, ...b, x: 9 }; return Object.keys(m).join(',') + '|' + Object.values(m).join(',') }
export function c_spread_untyped(): string { const a: Record<string, number> = { x: 1 }; const m = { ...a, y: 2 }; return Object.keys(m).join(',') + (m['y'] ?? 0) }
export function c_spread_optional(): string { return keys() + '/' + keys({ z: 3 }) }
export function c_spread_conditional(): string { const n = 3; const m: Record<string, number> = { k: 1, ...(n > 2 ? { z: 3 } : {}), ...(n > 5 ? { w: 3 } : {}) }; return Object.keys(m).join(',') }
`

describe('union records and plain aliases agree with the web', () => {
  it('has a row per case and no warnings', () => {
    expect(caseNames(RUN)).toHaveLength(12)
    expect(caseNames(KEYS)).toHaveLength(5)
    for (const target of ['swift', 'kotlin'] as const) {
      for (const src of [RUN, KEYS]) expect(emitCorpus(src, target).warnings, target).toEqual([])
    }
  })
  it.runIf(canRunSwift()).each([['values', RUN], ['keys in order', KEYS]])('Swift, %s', (_name, src) => expect(mismatches(caseNames(src), runWeb(src), runSwift(src))).toEqual([]), 300_000)
  it.runIf(canRunKotlinLite())('Kotlin, values', () => expect(mismatches(caseNames(RUN), runWeb(RUN), runKotlinLite(RUN))).toEqual([]), 300_000)
  it.runIf(canRunKotlin())('Kotlin, keys in order', () => expect(mismatches(caseNames(KEYS), runWeb(KEYS), runKotlin(KEYS))).toEqual([]), 300_000)
})

// The same shapes in a component: a record signal that starts empty, updated by spreading it, and an alias of a function
// type as a prop.
const VIEW = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Counts = Record<string, number>
type Format = (n: number) => string
interface CounterProps { format: Format; start: Counts }
function Counter(props: CounterProps) {
  const counts = signal<Counts>({})
  const last = signal<Record<string, number> | null>(null)
  return (
    <Stack>
      <Button onPress={() => counts.set({ ...props.start, ...counts(), a: 1 })}>set</Button>
      <Button onPress={() => counts.update((c) => ({ ...c, b: (c['b'] ?? 0) + 1 }))}>update</Button>
      <Button onPress={() => last.set({ ...(last() ?? {}), z: 1 })}>last</Button>
      <Text>{props.format(counts()['a'] ?? 0)}</Text>
    </Stack>
  )
}
export function App() { return <Counter format={(n) => String(n)} start={{ a: 0 }} /> }`

describe('a record signal and a function-type alias in a component', () => {
  it('no warnings', () => {
    for (const target of ['swift', 'kotlin'] as const) expect(transform(VIEW, { target }).warnings, target).toEqual([])
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(VIEW, { target: 'swift' }).code)
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(VIEW, { target: 'kotlin' }).code)
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})

describe('an alias that spells a native scalar keeps its name', () => {
  it.each([
    ['Double', 'swift', 'let d: Double', 'let n: Double'],
    ['Double', 'kotlin', 'd: Double', 'n: Double'],
    ['Int', 'swift', 'let d: Int', 'let n: Int'],
  ] as const)('type %s = number (%s)', (name, target, own, through) => {
    const src = `import { Text } from '@pyreon/primitives'
type ${name} = number
type Price = ${name}
export function App(props: { d: ${name}; n: Price }) { return <Text>{props.d + props.n}</Text> }`
    const code = transform(src, { target }).code
    expect(code).toContain(own)
    expect(code).toContain(through)
  })
})

describe('what a record literal cannot take is named', () => {
  it.each([
    ['a struct', 'interface P { a: number }\nexport function c_r(): string { const p: P = { a: 1 }; const m: Record<string, number> = { ...p, c: 3 }; return Object.keys(m).join() }', /spreads `\.\.\.p`, which is a `P` \(a struct\)/],
    ['a record of another type', "export function c_r(): string { const p: Record<string, string> = { a: 'x' }; const m: Record<string, string | number> = { ...p, c: 3 }; return Object.keys(m).join() }", /spreads `\.\.\.p`, which is a `/],
  ])('%s', (_name, src, message) => {
    for (const target of ['swift', 'kotlin'] as const) expect(transform(src, { target }).warnings.join('\n'), target).toMatch(message)
  })
})
