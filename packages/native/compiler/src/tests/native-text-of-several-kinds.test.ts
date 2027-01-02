// A list of several kinds of values, and the text of a value whose kind is known only when the program runs (#5240).
//
// `fixtures/several-kinds-cases.ts.txt` is one module of pure logic: it runs on the web, in Swift and in Kotlin, and
// every case must give the web's text. The component below it has such lists and texts, and is compiled for both.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const CASES = readFileSync(join(__dirname, 'fixtures/several-kinds-cases.ts.txt'), 'utf8')
const NAMES = caseNames(CASES)

const emit = (source: string, target: (typeof TARGETS)[number]): string => {
  const { code, warnings } = transform(source, { target })
  expect(warnings, target).toEqual([])

  return code
}

describe('lists of several kinds and their texts', () => {
  it('the web gives the answers this table is about', () => {
    const web = runWeb(CASES)
    const at = (name: string): string | undefined => web[NAMES.indexOf(name)]
    expect(at('c_mixed_literal')).toBe('2,true,x')
    expect(at('c_mixed_literal_nils')).toBe('0,true,,,2.5,q')
    expect(at('c_optional_list')).toBe('undefined|2,3|2,3|undefined|x2,3')
    expect(at('c_filter_boolean')).toBe('a b')
  })

  it('every case lowers without a warning', () => {
    for (const target of TARGETS) expect(emitCorpus(CASES, target).warnings, target).toEqual([])
  })

  it.runIf(canRunSwift())('Swift gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runSwift(CASES))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlin())('Kotlin gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runKotlin(CASES))).toEqual([])
  }, 900_000)
})

describe('a `null` in a place of the type `unknown`', () => {
  // Natively it is the one empty value, which is read as `undefined` there: the text would be "undefined" for the web's "null".
  const SHOW = 'function show(v: unknown): string { return `<${v}>` }\n'

  it.each([
    ['an argument', `${SHOW}export function f(): string { return show(null) }`],
    ['a value that may be one', `${SHOW}export function f(name: string | null): string { return show(name) }`],
    ['a variable', 'export function f(): string { let v: unknown = 1; v = null; return `${v}` }'],
    ['a field', 'type Row = { v: unknown }\nexport function f(): Row { return { v: null } }'],
    ['a signal', "import { signal } from '@pyreon/reactivity'\nimport { Text } from '@pyreon/primitives'\nexport function App() { const v = signal<unknown>(null); return <Text>{String(v())}</Text> }"],
  ])('is named: %s', (_where, source) => {
    for (const target of TARGETS) expect(transform(source, { target }).warnings.join('\n'), target).toContain('A `null` goes to a place of the type `unknown`')
  })

  it.each([
    ['`undefined`', `${SHOW}export function f(name?: string): string { return show(undefined) + show(name) }`],
    ['a type that says it', 'function show(v: string | number | null): string { return `<${v}>` }\nexport function f(): string { return show(null) }'],
  ])('and nothing else is: %s', (_what, source) => {
    for (const target of TARGETS) emit(source, target)
  })

  it('and `=== null`, which is false on the web for an `unknown` that is `undefined`, stops the build', () => {
    for (const target of TARGETS) expect(() => transform('export function f(v: unknown): boolean { return v === null }', { target }), target).toThrow('Compare loosely')
  })
})

describe('a text that may be missing with a number added to it', () => {
  // `name` is there in that branch, so this is a text like the other one, and no value of several kinds: iOS wrote `Optional("ab2")`.
  it.each([
    ['in a handler', "export function App() { const name = signal<string | null>('ab'); return <Button onPress={() => { const n = name(); console.log(n === null ? 'x' : n + n.length) }}>x</Button> }"],
    ['in a computed', "export function App() { const name = signal<string | null>('ab'); const line = computed(() => { const n = name(); return !n ? 'x' : n + 1 }); return <Text>{line()}</Text> }"],
  ])('is a text: %s', (_where, source) => {
    const head = "import { computed, signal } from '@pyreon/reactivity'\nimport { Button, Text } from '@pyreon/primitives'\n"
    for (const target of TARGETS) expect(emit(head + source, target), target).not.toContain('Any?')
  })
})

describe('a component with a list of several kinds', () => {
  const SOURCE = `
import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Size = 'small' | 'extra-large'
type Row = { id: number; cells: (string | number)[]; note: unknown }
export function Line(props: { parts: (string | number | undefined)[]; note: unknown }) {
  return <Text>{props.parts.join(' ')} {String(props.note)}</Text>
}
export function Table() {
  const open = signal(true)
  const count = signal(2)
  const names = signal<string[] | undefined>(undefined)
  const size = signal<Size>('small')
  const rows = signal<Row[]>([{ id: 1, cells: ['a', 1], note: undefined }])
  const label = computed(() => ['row', open() && 'open', size()].filter(Boolean).join(' '))

  return (
    <Stack>
      <Text>{[count(), open(), 'x'].join(',')}</Text>
      <Text>{names()?.join(',') ?? 'nobody'}</Text>
      <Text>{\`\${rows()[0]!.cells} \${[size(), size()]}\`}</Text>
      <Text>{label()}</Text>
      <Line parts={['a', count(), undefined]} note={count()} />
      <Line parts={rows()[0]!.cells} note={rows()[0]!.note} />
      <Button onPress={() => rows.set([{ id: 2, cells: [1.5, 'b'], note: 'n' }])}>next</Button>
    </Stack>
  )
}`

  it('is a list of `Any?`, and the text of each element is the web text', () => {
    const swift = emit(SOURCE, 'swift')
    for (const text of ['var cells: [Any?]', 'let parts: [Any?]', 'let note: Any?', 'parts: (["a", count, nil] as [Any?])', 'cells: ([1.5, "b"] as [Any?])']) expect(swift).toContain(text)
    const kotlin = emit(SOURCE, 'kotlin')
    for (const text of ['var cells: List<Any?>', 'parts: List<Any?>', 'note: Any?', 'parts = listOf<Any?>("a", count, null)', 'cells = listOf<Any?>(1.5, "b")']) expect(kotlin).toContain(text)
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftWithStubs(emit(SOURCE, 'swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', () => {
    expect(validateKotlin(emit(SOURCE, 'kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})

describe('a component whose state is a value of several kinds', () => {
  const SOURCE = `
import { computed, signal } from '@pyreon/reactivity'
import { Show } from '@pyreon/core'
import { Button, For, Stack, Text } from '@pyreon/primitives'
type Cell = string | number
type Row = { id: string | number; label: string }
export function Field(props: { title: Cell; sub?: Cell; any?: unknown }) {
  return (
    <Stack>
      <Text>{props.title}</Text>
      {props.sub && <Text>{props.sub}</Text>}
      {props.any ? <Text>there</Text> : null}
      <Text>{props.sub ?? 'none'}</Text>
      <Text>{props.title === 'a' ? 'first' : \`<\${props.title}>\`}</Text>
    </Stack>
  )
}
export function Form() {
  const cells = signal<Cell[]>(['a', 1])
  const one = signal<Cell>('a')
  const none = signal<Cell | null>(null)
  const any = signal<unknown>(3)
  const texts = computed(() => cells().map((c) => String(c)))
  const isLast = computed(() => cells().includes(2) || one() === 3)
  const rows = signal<Row[]>([{ id: 1, label: 'first' }, { id: 'b', label: 'second' }])
  const some = computed(() => cells().length && 'some')

  return (
    <Stack>
      <Button onPress={() => { one.set(3); any.set('x'); none.set(2); cells.set([...cells(), 2]) }}>change</Button>
      <Text>{texts().join(', ')}</Text>
      <Text>{one()}</Text>
      <Text>{\`\${one()} \${none()} \${any()}\`}</Text>
      {isLast() && <Text>last</Text>}
      {cells().includes(rows().length / 2) && <Text>half</Text>}
      <Show when={() => cells().includes(rows()[0]!.label.trim())}><Text>named</Text></Show>
      <Text>{some()}{cells().length > 2 ? cells().length : 'few'}</Text>
      <For each={cells()} by={(cell) => cell}>{(cell) => <Text>{cell}</Text>}</For>
      <For each={rows()} by={(row) => row.id}>{(row) => <Text>{row.label}</Text>}</For>
      <Field title={1} sub="x" />
      <Field title="a" sub={one()} any={any()} />
    </Stack>
  )
}`

  it('is `Any?`, tested as JavaScript tests it and shown as the web shows it', () => {
    const swift = emit(SOURCE, 'swift')
    for (const text of ['var cells: [Any?]', 'var one: Any? = "a"', 'var none: Any? = nil', 'var any: Any? = 3', 'if let sub, pyreonTruthy(sub)', 'pyreonSame(title, "a")', 'pyreonOptionalText(none, "null")', 'var some: Any? {', 'pyreonChildText(some)', 'ForEach(cells, id: \\.self.pyreonKey)', 'ForEach(rows, id: \\.id.pyreonKey)']) expect(swift).toContain(text)
    const kotlin = emit(SOURCE, 'kotlin')
    for (const text of ['mutableStateOf(listOf<Any?>("a", 1L))', 'mutableStateOf<Any?>("a")', 'mutableStateOf<Any?>(null)', 'mutableStateOf<Any?>(3L)', 'pyreonSame(title, "a")', 'pyreonOptionalText(none, "null")', 'pyreonChildText(some)', 'items(cells, key = { pyreonKey(it) })', 'items(rows, key = { pyreonKey(it.id) })']) expect(kotlin).toContain(text)
  })

  it('names a Set of several kinds, which iOS has no type for', () => {
    const source = `export function has(ids: Set<string | number>): boolean { return ids.has('a') }`
    expect(transform(source, { target: 'swift' }).warnings.join()).toContain('of several kinds')
    expect(transform(source, { target: 'kotlin' }).warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftWithStubs(emit(SOURCE, 'swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', () => {
    expect(validateKotlin(emit(SOURCE, 'kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})
