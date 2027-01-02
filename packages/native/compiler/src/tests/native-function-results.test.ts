import { describe, expect, it } from 'vitest'
import { NO_CASE_MATCHES } from '../function-results'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'
import { componentNames, pressInKotlin, pressInSwift, pressOnWeb } from './press-harness'

/**
 * In JavaScript one function can give a value on one path and nothing on another, end without a `return`, and write
 * `return save()` where `save` gives nothing. Each component's button runs such functions on the web, in Swift and in
 * Kotlin, and the lines it prints are compared.
 */

const HEAD = `
import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { Button } from '@pyreon/primitives'
function say(line: string): void { console.log(line) }`

const FILE = `
const moduleWord = signal('')
let rounds = 0
type Mode = 'grid' | 'list'
const MODES: Mode[] = ['grid', 'list']
type Row = { id: number; name: string }
type Note = { id: number; size?: number; text?: string; by: string | null }
const NOTES: Note[] = [{ id: 1, by: null }, { id: 2, size: 5, text: 'x', by: 'n' }]
function sizeOrZero(n: Note) { if (n.size === undefined) return 0; return n.size }
function nullOrText(n: number) { if (n > 0) return null; return 'text' }
function undefinedOrText(n: number) { if (n > 0) return undefined; return 'text' }
function nothingOrText(n: number) { if (n > 0) return; return 'text' }
function endsWithoutReturn(n: number) { if (n > 0) return 'positive' }
function endsWithoutReturnAnnotated(n: number): string | undefined { if (n > 0) { return 'positive' } }
function nestedNothing(n: number) { if (n > 0) { if (n > 5) { return 'big' } return } return 'small' }
function bothBranches(n: number) { if (n > 0) { return null } else { return 'else' } }
function findName(rows: Row[], id: number) { for (const row of rows) { if (row.id === id) return row.name } }
function findIndex(xs: string[], s: string) { for (let i = 0; i < xs.length; i++) { if (xs[i] === s) return i } }
function untilFive(n: number) { let i = n; while (true) { i = i + 1; if (i >= 5) return i } }
function someOf(n: number) { switch (n) { case 1: return 'one'; case 2: return 'two' } }
function allOf(mode: Mode) { switch (mode) { case 'grid': return 'G'; case 'list': return 'L' } }
function allOfText(mode: 'a' | 'b'): string { switch (mode) { case 'a': return 'A'; case 'b': return 'B' } }
function parsed(s: string) { try { if (s === 'bad') throw new Error('x'); return s + '!' } catch { return null } }
function rowOrNull(n: number) { if (n > 0) return null; const row: Row = { id: n, name: 'zero' }; return row }
function allOfFlag(on: boolean) { switch (on) { case true: return 'on'; case false: return 'off' } }
function gridOnly(mode: Mode) { switch (mode) { case 'grid': return 'G' } }
function neverSays(n: number) { return 'n' + String(n); say('never') }
function neverSaysAfterBoth(n: number) { if (n > 0) { return 'x' } else { return 'y' } say('never') }
function neverSaysAfterAll(mode: Mode) { switch (mode) { case 'grid': return 'G'; case 'list': return 'L' } say('never') }
function neverSaysAfterOne(mode: Mode): string { switch (mode) { case 'grid': return 'G' } return 'other'; say('never') }
const constText = (n: number) => { if (n > 0) return null; return 'text' }
const constSay = (s: string) => { say(s) }
const constSayValue = (s: string) => say('value ' + s)
const constEarly = (s: string) => { if (s === '') return; say(s) }
const constNoParameter = () => { if (rounds > 0) return null; return 'first' }
const constNoParameterEarly = () => { if (rounds > 0) return; say('ran') }
function saysTwice(s: string) { if (s === '') return say('empty'); say(s); return say(s) }
function saysThrough(s: string) { return saysTwice(s) }
function writesModule(s: string) { if (s === '') return moduleWord.set('none'); moduleWord.set(s) }
const useCart = defineStore('returns', () => {
  const n = signal(0)
  const add = (k: number) => { if (k > 2) return n.set(0); n.set(n() + k) }
  const label = (k: number) => { if (k > 0) return null; return 'zero' }
  return { n, add, label }
})
`

const component = (name: string, body: string): string => `
export function ${name}() {
  const total = signal(0)
  const word = signal('')
  ${body}
  return <Button onPress={go}>x</Button>
}`

const RUN = [
  component(
    'FileFunctions',
    `const go = () => {
    say(nullOrText(1) ?? 'none'); say(nullOrText(0) ?? 'none')
    say(undefinedOrText(1) ?? 'none'); say(undefinedOrText(0) ?? 'none')
    say(nothingOrText(1) ?? 'none'); say(nothingOrText(0) ?? 'none')
    say(endsWithoutReturn(1) ?? 'none'); say(endsWithoutReturn(0) ?? 'none')
    say(endsWithoutReturnAnnotated(1) ?? 'none'); say(endsWithoutReturnAnnotated(0) ?? 'none')
    say(nestedNothing(9) ?? 'none'); say(nestedNothing(1) ?? 'none'); say(nestedNothing(0) ?? 'none')
    say(bothBranches(1) ?? 'none'); say(bothBranches(0) ?? 'none')
    say(parsed('bad') ?? 'none'); say(parsed('ok') ?? 'none')
    say(rowOrNull(1)?.name ?? 'none'); say(rowOrNull(0)?.name ?? 'none')
    say('end')
  }`,
  ),
  component(
    'LoopsAndSwitches',
    `const go = () => {
    const rows: Row[] = [{ id: 1, name: 'a' }, { id: 2, name: 'b' }]
    say(findName(rows, 2) ?? 'none'); say(findName(rows, 3) ?? 'none')
    say(String(findIndex(['a', 'b'], 'b') ?? -1)); say(String(findIndex(['a', 'b'], 'c') ?? -1))
    say(String(untilFive(1)))
    say(someOf(1) ?? 'none'); say(someOf(2) ?? 'none'); say(someOf(3) ?? 'none')
    say(allOf('grid')); say(allOf('list')); say(allOfText('b')); say(allOfFlag(true).toUpperCase()); say(allOfFlag(false))
    say(gridOnly('grid') ?? 'none'); say(gridOnly('list') ?? 'none')
    say(neverSays(1).toUpperCase()); say(neverSaysAfterBoth(1).toUpperCase() + neverSaysAfterBoth(0))
    say(neverSaysAfterAll('grid').toLowerCase() + neverSaysAfterAll('list') + neverSaysAfterOne('grid') + neverSaysAfterOne('list'))
    say('end')
  }`,
  ),
  component(
    'FileConstants',
    `const go = () => {
    say(constText(1) ?? 'none'); say(constText(0) ?? 'none')
    constSay('a'); constSayValue('b'); constEarly(''); constEarly('c')
    constNoParameterEarly()
    say(constNoParameter() ?? 'none')
    rounds = 1
    constNoParameterEarly()
    say(constNoParameter() ?? 'none')
    say('end')
  }`,
  ),
  component(
    'ReturnsACallThatGivesNothing',
    `const local = (s: string) => { if (s === '') return word.set('empty'); word.set(s) }
  const orValue = (n: number) => { if (n > 0) return word.set('set'); return 'value' }
  const go = () => {
    saysTwice(''); saysTwice('x'); saysThrough('y')
    writesModule(''); say(moduleWord()); writesModule('z'); say(moduleWord())
    local(''); say(word()); local('w'); say(word())
    say(orValue(1) ?? 'none'); say(word()); say(orValue(0) ?? 'none')
    say('end')
  }`,
  ),
  component(
    'LocalFunctions',
    `const go = () => {
    const pick = (n: number) => { if (n > 0) return null; return 'text' }
    const noParameter = () => { if (total() > 0) return null; return 'text' }
    const runsOff = (n: number) => { if (n > 0) return 'positive' }
    const put = (s: string) => { if (s === '') return word.set('empty'); say(s) }
    say(pick(1) ?? 'none'); say(pick(0) ?? 'none'); say(noParameter() ?? 'none')
    say(runsOff(1) ?? 'none'); say(runsOff(0) ?? 'none')
    put(''); say(word()); put('put')
    const xs = ['a', '', 'b'].map((x) => { if (x === '') return null; return x + '!' })
    say(xs.map((x) => x ?? 'none').join(','));
    ['a', '', 'b'].forEach((x) => { if (x === '') return word.set('skipped'); say(x) })
    say(word())
    say('end')
  }`,
  ),
  component(
    'Callbacks',
    `const list = signal([1, 2, 3])
  const last = signal('')
  const go = () => {
    const rows: Row[] = [{ id: 1, name: 'a' }, { id: 3, name: 'b' }]
    say(rows.map((r) => { if (r.id > 2) return 'big' }).map((x) => x ?? 'none').join(','))
    say(list().map((n) => { if (n > 2) return; return 'x' + String(n) }).map((x) => x ?? 'none').join(','))
    say(list().map((n, i) => { if (i === 1) return n * 1 }).map((x) => x ?? 0).join(','))
    say(rows.find((r) => { if (r.id > 2) return true })?.name ?? 'none')
    say(String(rows.filter((r) => { if (r.id > 5) return; return r.id > 2 }).length))
    say(String(rows.findIndex((r) => { if (r.id > 2) return true })))
    say(rows.some((r) => { if (r.id > 5) return true }) ? 'some' : 'nobody')
    say(rows.every((r) => { if (r.id < 5) return true }) ? 'all' : 'not all')
    say(MODES.map((m) => { switch (m) { case 'grid': return 'G' } }).map((x) => x ?? 'none').join(','))
    say(MODES.map((m) => { const own = m; switch (own) { case 'grid': return 'G'; case 'list': return 'L' } }).join(','))
    say(String(MODES.filter((m) => { switch (m) { case 'grid': return true } }).length))
    rows.map((r) => { if (r.id > 2) return say('big ' + r.name); say('small ' + r.name) })
    rows.map((r) => { if (r.id > 2) return last.set(r.name); say('kept ' + last()) })
    rows.map((r) => { if (r.id > 2) return undefined; say('first ' + r.name) })
    say(last())
    const placed = list().map((n, i) => { if (i > 0) return 'at ' + String(n) })
    say(placed.map((x) => x ?? 'none').join(','))
    const made = rows.map((r): Row | undefined => { if (r.id > 2) return { id: r.id, name: 'made' } })
    say(made.map((x) => (x ? x.name : 'none')).join(','))
    say('end')
  }`,
  ),
  component(
    'FunctionsThatTestFirst',
    `const textOrNone = (n: Note) => { if (n.text === undefined) return 'none'; return n.text }
  const go = () => {
    say(NOTES.map((n) => { if (n.text === undefined) { return null } else { return n.text } }).map((t) => (t === null ? '-' : t)).join(','))
    say(NOTES.map((n) => { if (n.text === undefined) return null; return n.text }).map((t) => (t === null ? '-' : t)).join(','))
    say(NOTES.map((n) => { if (n.by === null) return undefined; return n.by }).map((t) => (t === undefined ? '-' : t)).join(','))
    say(NOTES.map((n) => { if (n.size === undefined) return 0; return n.size }).map((k) => k + 1).join(','))
    say(NOTES.map((n) => { if (n.size !== undefined) return n.size; return 0 }).map((k) => k + 1).join(','))
    say(NOTES.map((n) => { const size = n.size; if (size === undefined) return 0; return size + 2 }).map((k) => k + 1).join(','))
    const sizeOf = (n: Note) => { if (n.size === undefined) return 0; return n.size }
    for (const n of NOTES) say(String(sizeOf(n) + 1))
    for (const n of NOTES) say(String(sizeOrZero(n) + 1))
    for (const n of NOTES) say(String(textOrNone(n).length))
    say('end')
  }`,
  ),
  component(
    'StoreFunctions',
    `const cart = useCart()
  const go = () => {
    cart.store.add(1); say(String(cart.store.n())); cart.store.add(3); say(String(cart.store.n()))
    say(cart.store.label(1) ?? 'none'); say(cart.store.label(0) ?? 'none')
    say('end')
  }`,
  ),
  `
export function InlineHandlerThatWrites() {
  const word = signal('')
  return <Button onPress={() => { if (word() === '') { word.set('w'); say(word()); say('end'); return word.set('x') } say('never') }}>x</Button>
}
export function HandlerGivenDown() {
  const word = signal('')
  return <Child onPick={(id) => { say('picked ' + id); if (id === 'b') return word.set('b'); say('end') }} />
}
export function CallbacksGivenDown() {
  return <Row2 format={(k) => { switch (k) { case 1: return 'one' } }} onName={(k) => { if (k > 1) return; return 'n' + String(k) }} />
}
function Row2(props: { format: (k: number) => string | undefined; onName: (k: number) => string | undefined }) {
  return <Button onPress={() => { for (const k of [1, 2]) { say(props.format(k) ?? 'none'); say(props.onName(k) ?? 'none') } say('end') }}>c</Button>
}
function Child(props: { onPick: (id: string) => void }) {
  const pick = (id: string) => { if (id === '') return; return props.onPick(id) }
  return <Button onPress={() => { pick(''); pick('b'); pick('a') }}>c</Button>
}`,
]

const SRC = `${HEAD}${FILE}${RUN.join('\n')}\n`

describe('a function that gives a value on some paths only', () => {
  const web = pressOnWeb(SRC)

  it('every component runs to its end on the web', () => {
    expect(Object.keys(web)).toEqual(componentNames(SRC))
    expect(Object.entries(web).filter(([, lines]) => !lines.includes('end'))).toEqual([])
  })

  it.each(['swift', 'kotlin'] as const)('%s: nothing is named', (target) => {
    expect(transform(SRC, { target }).warnings).toEqual([])
  })

  it.skipIf(!isSwiftcAvailable())('in Swift', () => {
    expect(pressInSwift(SRC)).toEqual(web)
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin', () => {
    expect(pressInKotlin(SRC)).toEqual(web)
  })
})

describe.each(['swift', 'kotlin'] as const)('what is not known about a function keeps its plain form, on %s', (target) => {
  const emitted = (top: string) => transform(`${top}\nexport function App() { return <Text>x</Text> }`, { target })
  const pick = (type: string): string => `function pick(k: string): ${type} { switch (k) { case 'a': return 'x' } }`

  it.each([
    ['imported from a file that is not read', `import type { Maybe } from './types'\n${pick('Maybe')}`, 'Maybe'],
    ['of another type', `type Opt<T> = T | undefined\n${pick('Opt<string>')}`, 'Opt'],
  ])('a result type %s: the end stays open and is named', (_what, src, name) => {
    const { code, warnings } = emitted(src)

    expect(code).not.toContain(NO_CASE_MATCHES)
    expect(warnings).toContainEqual(expect.stringContaining(`function \`pick\` does not \`return\` on every path, and its result type \`${name}\` is declared nowhere`))
  })

  it('a result type that is a value: an unknown case reports itself', () => {
    const { code, warnings } = emitted(pick('string'))

    expect(code).toContain(NO_CASE_MATCHES)
    expect(warnings).toEqual([])
  })

  it('a callback of `map` that gives a value of an unknown type on some paths stops the build', () => {
    const src = (end: string): string => `export function App(props: { load: (n: number) => unknown }) { const all = [1, 2].map((n) => { if (n > 1) return props.load(n)${end} }); return <Text>{String(all.length)}</Text> }`

    expect(() => transform(src(''), { target })).toThrow('The callback of `map` gives a value on one path and nothing on another')
    expect(() => transform(src('; return props.load(0)'), { target })).not.toThrow()
  })

  it('the message about such a `map` says what to write for a list without a type and for a view', () => {
    const app = (map: string): string => `export function App(props: { all: unknown; rows: { id: number; name: string }[] }) { return <Stack>{${map}}</Stack> }`

    expect(() => transform(app(`String((props.all as never).map((r) => { if (r) return 'x' }).length)`), { target })).toThrow('signal<Row[]>(rows)')
    expect(() => transform(app('props.rows.map((r) => { if (r.id > 1) return <Text>{r.name}</Text> })'), { target })).toThrow('`<For each={rows()} by={(row) => row.id}>`')
  })

  it('an arrow with a capital letter and no JSX is no helper', () => {
    const { code } = emitted(`const Gate = (props: { on: boolean; name: string }) => { if (props.on) { console.log(props.name) } }`)

    expect(code).not.toMatch(/fun[c]? Gate\((_ )?props/)
  })
})
