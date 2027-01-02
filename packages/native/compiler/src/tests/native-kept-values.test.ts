// A `Map`, a `Set`, a list or an object that a component declares and one of its functions changes in place is one value
// for as long as the component is on the screen (kept-values.ts). The web runs the component once. SwiftUI and Compose run
// it again after every change, and there the value was made anew: a cache never held anything.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'
import { componentNames, pressInKotlin, pressInSwift, pressOnWeb } from './press-harness'

const SRC = `
import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'

type Person = { name: string; age: number }
type Job = { rank: number; cost: (n: number) => number }
type Mode = 'in-use' | 'free'
type Seat = { id: number; mode: Mode; next?: Mode }

function modeText(mode: Mode | null): string { return mode ?? 'none' }
function modeLength(mode: Mode): number { return mode.length }

export function AMap() {
  const seen = new Map<string, number>()
  return <Button onPress={() => { seen.set('k' + String(seen.size), 1); console.log(seen.size) }}>x</Button>
}
export function AMapWithEntries() {
  const seen = new Map<string, number>([['a', 5]])
  return <Button onPress={() => { seen.set('a', (seen.get('a') ?? 0) + 1); console.log(seen.get('a') ?? 0) }}>x</Button>
}
export function ASetInAFunction() {
  const seen = new Set<string>()
  function first(key: string): boolean { if (seen.has(key)) return false; seen.add(key); return true }
  return <Button onPress={() => { console.log(first('a') ? 'new' : 'known') }}>x</Button>
}
export function AMapEmptied() {
  const seen = new Map<string, number>()
  return <Button onPress={() => { seen.set('a', 1); seen.set('k' + String(seen.size), 1); if (seen.size > 2) seen.clear(); console.log(seen.size) }}>x</Button>
}
export function ARecord() {
  const counts: Record<string, number> = {}
  return <Button onPress={() => { counts['a'] = (counts['a'] ?? 0) + 2; console.log(counts['a'] ?? 0) }}>x</Button>
}
export function AList() {
  const log: string[] = []
  return <Button onPress={() => { log.push('a'); console.log(log.length) }}>x</Button>
}
export function AListWithEntries() {
  const log = [3, 4]
  return <Button onPress={() => { log[0] = log[0] + 1; log.push(9); console.log(log[0] + log.length) }}>x</Button>
}
export function AListSortedByItself() {
  const log = [3, 1, 2]
  const rank = (n: number): number => (n === 1 ? log.length * 10 : n)
  return <Button onPress={() => { log.sort((a, b) => rank(a) - rank(b)); log.sort((a, b) => (log.length > 9 ? 0 : a - b)); log.sort((a, b) => rank(a) - rank(b)); console.log(log.join(',')) }}>x</Button>
}
export function AListSortedByAMethodThatReadsIt() {
  const log = [3, 1, 2]
  const jobs: Job[] = [{ rank: 2, cost: (n) => n * log.length }, { rank: 1, cost: (n) => n + log.length }]
  return <Button onPress={() => { jobs.sort((a, b) => a.cost(1) - b.cost(1)); log.push(4); jobs.sort((a, b) => a.cost(jobs.length) - b.cost(1)); console.log(jobs.map((j) => j.rank).join(',')) }}>x</Button>
}
export function AListFromACall() {
  const log = 'a,b'.split(',')
  return <Button onPress={() => { console.log(log.pop() ?? 'none'); log.unshift('c'); log.reverse(); console.log(log[0]); console.log(log.length) }}>x</Button>
}
export function AListWithASpread() {
  const base = ['a']
  const log = [...base, 'b']
  return <Button onPress={() => { log.push('c'); console.log(base.length + log.length) }}>x</Button>
}
export function AListGivenANewValue() {
  let log: string[] = []
  return <Button onPress={() => { log.push('a'); log = [...log, 'b']; log.push('c'); console.log(log.length) }}>x</Button>
}
export function AnObject() {
  const box = { n: 0 }
  return <Button onPress={() => { box.n = box.n + 1; console.log(box.n) }}>x</Button>
}
export function AnObjectInAText() {
  const box = { open: false, turns: 0, at: { x: 1 } }
  const press = () => { box.open = !box.open; box.turns += 2; box.at.x++; console.log(String(box.open) + box.turns + '/' + box.at.x) }
  return <Button onPress={press}>x</Button>
}
export function AnObjectOfAType() {
  const user: Person = { name: 'ann', age: 30 }
  const birthday = () => { user.age++ }
  return <Button onPress={() => { birthday(); console.log(user.age) }}>x</Button>
}
export function ReadByASignal() {
  const box = { n: 3 }
  const start = signal(box.n)
  return <Button onPress={() => { box.n = box.n + 1; console.log(start() + box.n) }}>x</Button>
}
export function ReadByAComputed() {
  const seen = new Map<string, number>()
  const n = signal(10)
  const total = computed(() => n() + seen.size)
  return <Button onPress={() => { seen.set('a', 1); n.set(n() + 1); console.log(n()); if (total() < 0) console.log('never') }}>x</Button>
}
export function ACacheInAComputed() {
  const cache = new Map<number, number>()
  const n = signal(1)
  const twice = computed(() => {
    const known = cache.get(n())
    if (known !== undefined) return known
    cache.set(n(), n() * 2)
    return n() * 2
  })
  return <Stack><Text>{() => twice()}</Text><Button onPress={() => { n.set(n() + 1); console.log(twice()); console.log(cache.has(n()) ? 'kept' : 'lost') }}>x</Button></Stack>
}
export function ACounterInAComputed() {
  let runs = 0
  const n = signal(1)
  const twice = computed(() => { runs++; return n() * 2 })
  return <Stack><Text>{() => twice()}</Text><Button onPress={() => { n.set(n() + 1); console.log(twice()); console.log(runs > 0 ? 'counted' : 'lost') }}>x</Button></Stack>
}
export function AListInAFunctionThatIsShown() {
  let lines: string[] = []
  const n = signal(1)
  const line = () => { lines = [...lines, 'l']; return 'n' + String(n()) }
  return <Stack><Text>{() => line()}</Text><Button onPress={() => { n.set(n() + 1); console.log(line()); console.log(lines.length > 0 ? 'kept' : 'lost') }}>x</Button></Stack>
}
export function AMapWithTwoNames() {
  const seen = new Map<string, number>()
  const other = seen
  return <Button onPress={() => { other.set('k' + String(seen.size), 1); console.log(seen.size); console.log(other.size) }}>x</Button>
}
export function AListWithThreeNames() {
  const log: string[] = []
  const other = log
  const third = other
  const add = (other: string) => { third.push(other) }
  return <Button onPress={() => { add('a'); other.push('b'); console.log(log.join('')) }}>x</Button>
}
export function AnObjectWithTwoNames() {
  const user: Person = { name: 'ann', age: 30 }
  const same = user
  return <Button onPress={() => { same.age++; console.log(user.age) }}>x</Button>
}
export function StartsWithAFunction() {
  const first = () => 7
  const log = [first()]
  return <Button onPress={() => { log.push(1); console.log(log.join('-')) }}>x</Button>
}
export function StartsWithAComputed() {
  const n = signal(3)
  const twice = computed(() => n() * 2)
  const log = [twice(), 1]
  return <Button onPress={() => { log.push(n()); console.log(log.join('-')) }}>x</Button>
}
export function AListOfFunctions() {
  const n = signal(0)
  const jobs: (() => void)[] = [() => { n.set(n() + 1) }]
  return <Button onPress={() => { jobs.push(() => { n.set(n() + 10) }); for (const job of jobs) job(); console.log(n()) }}>x</Button>
}
export function AListOfFunctionsThatReadWhatIsKept() {
  const n = signal(1)
  const log = [1]
  const jobs = [() => n() + log.length]
  return <Button onPress={() => { n.set(n() + 10); log.push(2); for (const job of jobs) console.log(job()); jobs.push(() => log.length) }}>x</Button>
}
export function ValuesThatMayBeMissing() {
  let name: string | null = 'a'
  let size: number | null = 1.5
  let lines: string[] | undefined = ['l']
  return <Button onPress={() => { console.log(name ?? 'none'); console.log(size ?? 0.5); console.log(lines?.length ?? 0); name = name === null ? 'b' : null; size = null; lines = undefined }}>x</Button>
}
export function AnEmptyListOfFunctions() {
  const jobs: (() => void)[] = []
  return <Button onPress={() => { jobs.push(() => { console.log('j') }); for (const job of jobs) job() }}>x</Button>
}
export function StartsEmpty() {
  let last: Person | null = null
  let names: string[] = []
  return <Button onPress={() => { names = [...names, 'x']; last = { name: 'b', age: names.length }; console.log(last?.age ?? 0) }}>x</Button>
}
export function AMemberOfAUnion() {
  let mode: Mode | null = 'free'
  let first: Mode | null = null
  let second: Mode | undefined = undefined
  return <Button onPress={() => { mode = mode === 'free' ? 'in-use' : 'free'; console.log(mode); console.log(first ?? 'none'); first = mode; console.log(second ?? 'empty'); second = 'free' }}>x</Button>
}
export function AMemberFromASignal() {
  const shown = signal<Mode>('in-use')
  let last: Mode | null = null
  let sure: Mode = 'free'
  return <Button onPress={() => { console.log(modeText(last)); last = shown(); sure = shown(); console.log(modeLength(sure)); shown.set(last === 'free' ? 'in-use' : 'free'); if (last !== null) console.log(modeLength(last)) }}>x</Button>
}
export function AMemberThatIsCompared() {
  const shown = signal<Mode>('in-use')
  const seats: Seat[] = [{ id: 1, mode: 'in-use' }, { id: 2, mode: 'free' }]
  let last: Mode | null = null
  let free: Mode | undefined = 'free'
  return <Button onPress={() => { console.log(last !== shown() ? 'new' : 'known'); last = shown(); if (shown() === last) console.log('same'); for (const seat of seats) { if (seat.mode === last) console.log(seat.id) } console.log(seats.filter((s) => s.mode !== free).length); free = undefined; shown.set('free') }}>x</Button>
}
export function AMemberFromAList() {
  const modes: Mode[] = ['in-use', 'free']
  let mode: Mode | null = null
  let i = 0
  return <Button onPress={() => { mode = modes[i % 2]!; i++; console.log(mode); for (const m of modes) { if (m === mode) console.log(modeLength(m)) } }}>x</Button>
}
export function AMemberThatIsLookedFor() {
  const shown = signal<Mode>('in-use')
  const all = signal<Mode[]>(['free'])
  const open: Mode[] = ['free']
  const seats: Seat[] = [{ id: 1, mode: 'free', next: 'in-use' }, { id: 2, mode: 'free' }]
  const past: Mode[] = []
  const first = computed(() => open[0]!)
  let mode: Mode | null = null
  let i = 0
  return <Button onPress={() => { console.log(mode ?? shown()); if (mode !== null && open.includes(mode)) console.log('open'); if (mode !== null) { past.push(mode); console.log(all().indexOf(mode)) } past.push('free'); console.log(past.join('-')); mode = seats[i % 2]!.next ?? first(); i++ }}>x</Button>
}
export function ATextThatIsLookedFor() {
  const modes: Mode[] = ['in-use', 'free']
  const all = signal<Mode[]>(['free', 'in-use'])
  const text = signal('in-use')
  return <Button onPress={() => { console.log(modes.includes(text() as Mode) ? 'yes' : 'no'); console.log(modes.indexOf(text() as Mode)); console.log(all().lastIndexOf(text() as Mode)); console.log(all()[1]!); text.set(text() + '!') }}>x</Button>
}
export function AMemberOrAnotherText() {
  const seats: Seat[] = [{ id: 1, mode: 'free', next: 'in-use' }, { id: 2, mode: 'free' }]
  const open = signal<Seat[]>([{ id: 1, mode: 'free', next: 'in-use' }, { id: 2, mode: 'free' }])
  const text = signal('other')
  const modes: Mode[] = ['in-use', 'free']
  let i = 0
  return <Button onPress={() => { const at = i % 2; console.log(seats[at]!.next ?? 'none'); const next: string = seats[at]!.next ?? text(); console.log(next); const shown = open()[at]!.next ?? 'some'; console.log(shown + '!'); console.log(open()[at]!.next ?? 'free'); modes.fill('free'); console.log(modes.join('-')); i++ }}>x</Button>
}
export function AListThatChangesInACheck() {
  const name = signal<string | null>('n')
  const first: Mode[] = []
  let last: string | null = null
  let mode: Mode = 'free'
  return <Button onPress={() => { const out: string[] = ['a', 'b']; let all: string[] = ['z']; const held: Mode[] = []; if (last !== null) { console.log(last); out.unshift('x'); out.reverse(); all = [...all, last]; held.push(mode); held.unshift('in-use') } if (name() !== null) { out.unshift(name()!); out.sort((a, b) => (a < b ? -1 : 1)) } console.log(out.join('-')); console.log(all.join('-')); console.log(held.join('-')); first.unshift(mode); first.unshift('in-use'); console.log(first.join('-')); last = 'q' }}>x</Button>
}
export function ACleanUpFunction() {
  let stop: (() => void) | undefined = undefined
  let end: (() => void) | null = null
  let n = 0
  const start = (name: number) => { stop?.(); stop = () => { console.log('stopped' + name) } }
  return <Button onPress={() => { n++; start(n); end?.(); end = n === 2 ? null : () => { console.log('end') }; console.log('go') }}>x</Button>
}
export function AFunctionThatGivesAValue() {
  let ask: (() => number) | undefined = undefined
  const twice = (ask: () => number): number => ask() + ask()
  return <Button onPress={() => { const got = ask?.() ?? 1; console.log('got' + got); ask = () => got + 2; if (ask) console.log('now' + ask()); console.log('t' + twice(() => 2)) }}>x</Button>
}
`

// Kotlin has a list that cannot change there, and says so.
const SORTED_IN_AN_OBJECT = `
import { Button } from '@pyreon/primitives'

type Numbers = { items: number[] }

export function AListOfAnObjectThatMayBeMissing() {
  let box: Numbers | null = { items: [3, 1, 2] }
  const rank = (n: number): number => (box === null ? 0 : n * box.items.length)
  return <Button onPress={() => { box?.items.sort((a, b) => rank(a) - rank(b)); console.log(box === null ? 'none' : box.items.join(',')); if (rank(1) > 3) box = null }}>x</Button>
}
`

// The class of a type without a name holds the text itself on Android. iOS does not build this one.
const FROM_A_TYPE_WITHOUT_A_NAME = `
import { signal } from '@pyreon/reactivity'
import { Button } from '@pyreon/primitives'

type Mode = 'in-use' | 'free'

export function AMemberFromAnObject() {
  const seat = signal<{ mode: Mode }>({ mode: 'in-use' })
  let last: Mode | null = null
  return <Button onPress={() => { console.log(last === seat().mode ? 'same' : 'new'); last = seat().mode; console.log(last); seat.set({ mode: 'free' }) }}>x</Button>
}
`

const emit = (target: 'swift' | 'kotlin', [declarations, press, before = '']: readonly string[]): string =>
  transform(
    `import { signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { Button, Text } from '@pyreon/primitives'
type Person = { name: string; age: number }
${before}
export function App(props: { start: number }) {
  ${declarations}
  return <Button onPress={() => { ${press} }}>x</Button>
}`,
    { target },
  ).code!

describe('a value that a component changes in place is kept', () => {
  it('on the web: every press sees what the one before left', () => {
    const ran = pressOnWeb(SRC, 3)

    expect(Object.keys(ran)).toEqual(componentNames(SRC))
    expect(ran).toMatchObject({ AMap: '1,2,3', AMapWithEntries: '6,7,8', ASetInAFunction: 'new,known,known', AList: '1,2,3', AnObject: '1,2,3', ACacheInAComputed: '4,kept,6,kept,8,kept', AMapWithTwoNames: '1,1,2,2,3,3', AListOfFunctions: '11,32,63' })
  })

  it.skipIf(!isSwiftcAvailable())('in Swift, as on the web', () => {
    expect(pressInSwift(SRC, 3)).toEqual(pressOnWeb(SRC, 3))
  })

  it.skipIf(!isSwiftcAvailable())('in Swift, for a list in an object that may be missing', () => {
    expect(transform(SORTED_IN_AN_OBJECT, { target: 'swift' }).code).toContain('if let pyreonSorted = box?.items.sorted(by: ')
    expect(pressInSwift(SORTED_IN_AN_OBJECT, 2)).toEqual(pressOnWeb(SORTED_IN_AN_OBJECT, 2))
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin, as on the web', () => {
    expect(pressInKotlin(SRC, 3)).toEqual(pressOnWeb(SRC, 3))
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin, for a member of a union in an object whose type has no name', () => {
    expect(pressInKotlin(FROM_A_TYPE_WITHOUT_A_NAME, 3)).toEqual(pressOnWeb(FROM_A_TYPE_WITHOUT_A_NAME, 3))
  })

  it('is a box of the view in Swift and remembered in Kotlin', () => {
    const map = ['const seen = new Map<string, number>()', "seen.set('a', 1)"]

    expect(emit('swift', map)).toContain('@PyreonKept private var seen: PyreonMap<String, Int> = PyreonMap<String, Int>()')
    expect(emit('kotlin', map)).toContain('val seen = remember { mutableMapOf<String, Long>() }')
  })

  it('has the types of the literal that it starts with, also where the component has a function', () => {
    const box = ['const box = { turns: 0, at: { x: 1 } }\n  const again = (): void => { box.turns += 2 }', "again(); box.at.x++; console.log('n' + box.turns + box.at.x)"]
    expect(emit('swift', box)).toContain('"n" + String(box.turns) + String(box.at.x)')
    expect(emit('kotlin', box)).toContain('"n" + (box.turns).toString() + (box.at.x).toString()')
  })

  it('is sorted where it lies only when the comparator is proven not to read it', () => {
    const sorted = (compare: string): string => emit('swift', ["const rows = ['b', 'a']\n  const by = (a: string, b: string): number => rows.indexOf(a) - rows.indexOf(b)", `rows.sort((a, b) => ${compare})`, 'const tools = { by: (a: string, b: string): number => a.length - b.length }'])
    const reads = ['by(a, b)', 'tools.by(a, b)', 'rows.length - a.length', 'props.start - a.length', '[a].concat(b).length - 1']
    const proven = ['a.length - b.length', 'a.toLowerCase().localeCompare(b.toLowerCase())', '(a > b ? 1 : a < b ? -1 : 0)', 'Math.abs(a.length) - Number(b)']
    for (const compare of reads) expect(sorted(compare)).toContain('rows = rows.sorted(by: { a, b in ')
    for (const compare of proven) expect(sorted(compare)).toContain('rows.sort(by: { a, b in ')
  })

  it('is a text where its type is a union of texts, also when it may be missing', () => {
    const mode = ["let mode: Mode | null = 'a'", "mode = mode === 'a' ? 'b' : 'a'; console.log(mode)", "type Mode = 'a' | 'b'"]

    expect(emit('swift', mode)).toContain('@PyreonKept private var mode: String? = "a"')
    expect(emit('swift', mode)).toContain('mode = mode == "a" ? "b" : "a"')
    expect(emit('kotlin', mode)).toContain('var mode by remember { PyreonKept<String?>("a") }')
    expect(emit('kotlin', mode)).toContain('mode = if (mode == "a") "b" else "a"')
  })

  it('is compared as a text with a member of a union, and takes its text', () => {
    const last = ["const shown = signal<Mode>('a')\n  const modes: Mode[] = ['a', 'b']\n  let last: Mode | null = null", "if (last !== shown()) console.log('new'); last = modes[0]!", "type Mode = 'a' | 'b'"]

    expect(emit('swift', last)).toContain('if last != shown.rawValue {')
    expect(emit('swift', last)).toContain('let modes: [Mode] = [.a, .b]')
    expect(emit('kotlin', last)).toContain('if (last != shown.rawValue) {')
    expect(emit('swift', last)).toContain('last = (([.a, .b] as [Mode])[0]).rawValue')
    expect(emit('kotlin', last)).toContain('last = (modes[0]).rawValue')
  })

  it('is changed in a list where a check for it gives the body a name of its own', () => {
    const last = ['let last: string | null = null', "const out: string[] = ['a']; if (last !== null) { console.log(last); out.unshift('x'); out.reverse() } last = out[0]!"]

    expect(emit('swift', last)).toMatch(/if let last \{[^}]*out\.insert\("x", at: 0\)\s+out\.reverse\(\)/)
    expect(emit('kotlin', last)).toMatch(/out\.add\(0, "x"\)\s+out\.reverse\(\)/)
  })

  it('is called where it holds a function, and a signal that holds one is read', () => {
    const stop = ["let stop: (() => void) | undefined = undefined\n  const job = signal<(() => void) | undefined>(undefined)", "stop?.(); stop = job()"]

    expect(emit('swift', stop)).toMatch(/stop\?\(\)\s+stop = job$/m)
    expect(emit('kotlin', stop)).toMatch(/stop\?\.invoke\(\)\s+stop = job$/m)
  })

  it('takes its first value from a prop, in the init of the view', () => {
    const user = ["const user: Person = { name: 'a', age: props.start }", 'user.age++']

    expect(emit('swift', user)).toContain('_user = PyreonKept(initialValue: Person(name: "a", age: start))')
    expect(emit('kotlin', user)).toContain('val user: Person = remember { Person(name = "a", age = start) }')
  })

  it('is kept when a mount callback or a hook of the file changes it', () => {
    const mount = ["const seen = new Set<string>()\n  onMount(() => { seen.add('m') })", 'console.log(seen.size)']
    const hook = ['const { go } = useSeen()', 'go()', "function useSeen() {\n  const seen = new Set<string>()\n  const go = () => { seen.add('a') }\n  return { go }\n}"]
    for (const source of [mount, hook]) {
      expect(emit('swift', source)).toMatch(/@PyreonKept private var \w*seen\w*: PyreonSet<String>/)
      expect(emit('kotlin', source)).toMatch(/val \w*seen\w* = remember \{ mutableSetOf<String>\(\) \}/)
    }
  })

  it('stays a plain local when nothing changes it, or when the changed one is another of the same name', () => {
    const read = ["const names = ['a', 'b']", 'console.log(names.length)']
    const other = ["const names = ['a', 'b']\n  const add = (names: string[]) => { names.push('c') }", "add(['x']); console.log(names.length)"]
    const inner = ["const names = ['a', 'b']", "const names = ['c']; names.push('d'); console.log(names.length)"]
    for (const source of [read, other, inner]) {
      expect(emit('swift', source)).not.toContain('private var names')
      expect(emit('kotlin', source)).not.toContain('remember')
    }
  })
})

const warnings = (target: 'swift' | 'kotlin', source: string): string[] => transform(source, { target }).warnings

const app = (declarations: string, press: string, shown = ''): string => `
import { computed, signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
type Row = { id: string }
function Count(props: { of: Set<string> }) { return <Text>{() => String(props.of.size)}</Text> }
export function App(props: { rows: Row[]; id: number }) {
  ${declarations}
  return <Stack><Button onPress={() => { ${press} }}>x</Button>${shown}</Stack>
}`

describe('a kept value that something else holds too', () => {
  // iOS copies the value for the second holder, so the change would be lost there.
  const HELD: Record<string, readonly [declarations: string, press: string, changed: string, holder: string, shown?: string]> = {
    'an object': ["const log: string[] = []\n  const box = { log }", "log.push('a')", 'log', '`box`'],
    'changed through the object': ["const log: string[] = []\n  const box: { log: string[] } = { log }", "box.log.push('a'); console.log(log.length)", 'box.log', '`log`'],
    'a signal': ["const log: string[] = []\n  const shown = signal(log)", "log.push('a')", 'log', '`shown`'],
    'a name that gets a new value': ["const log: string[] = []\n  let other = log", "other.push('a'); other = []", 'other', '`log`'],
    'one of two': ["const log: string[] = []\n  const other = props.id > 1 ? log : []", "other.push('a')", 'other', '`log`'],
    'a component': ['const seen = new Set<string>()', "seen.add('a')", 'seen', 'hands `seen` on', '<Count of={seen} />'],
  }
  for (const [name, [declarations, press, changed, holder, shown]] of Object.entries(HELD)) {
    it(`stops the build for iOS and names both: ${name}`, () => {
      const source = app(declarations, press, shown)

      expect(() => transform(source, { target: 'swift' })).toThrow(`A function of the component changes \`${changed}\``)
      expect(() => transform(source, { target: 'swift' })).toThrow(holder)
      expect(warnings('kotlin', source).filter((w) => w.includes(holder) && w.includes(`\`${changed}\``))).toHaveLength(1)
    })
  }

  it('says nothing about a value with one name, or about its text', () => {
    const quiet = [
      app("const log: string[] = []", "log.push('a'); console.log(log.join(',') + JSON.stringify(log))", '<Text>{() => String(log.length)}</Text>'),
      app("const log: number[] = []", "log.push(1); console.log(log.map((n) => n + props.id).join(','))"),
      app("const counts: Record<string, number> = {}", "counts['a'] = (counts['a'] ?? 0) + 1"),
      app("const user: Row = { id: 'a' }", "user.id = 'b'"),
      app("const all: Row[] = [{ id: 'a' }]", "all[0].id = 'b'; all.push({ id: 'c' }); console.log(all[0].id)"),
    ]
    for (const source of quiet) for (const target of ['swift', 'kotlin'] as const) expect(warnings(target, source)).toEqual([])
  })
})

describe('what is named', () => {
  it('a kept value with the name of a prop', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(warnings(target, app('const rows = [...props.rows]', "rows.push({ id: 'a' })"))).toEqual([expect.stringContaining('the local `rows` has the same name as the prop `rows`')])
    }
  })

  it('a held function that reads a prop, itself or through another function', () => {
    const save = 'const save = () => { console.log(props.id) }\n  const jobs: (() => void)[] = []'
    const held = [
      app(save, 'jobs.push(save)'),
      app(save, 'jobs.push(() => save())'),
      app(`const newest = computed(() => props.id)\n  ${save.replace('props.id', 'newest()')}`, 'jobs.push(() => { save() })'),
      app('let jobs: (() => void) | null = null', 'jobs = () => { console.log(props.id) }'),
      app('const jobs = [() => { console.log(props.id) }]', 'jobs.push(() => { console.log(1) })'),
      app('const jobs: (() => void)[] = []', 'jobs.push(() => { console.log(props.id) })'),
    ]
    for (const source of held) expect(warnings('swift', source)).toEqual([expect.stringContaining('`jobs` holds a function that reads `props.id`')])
    expect(warnings('swift', app('const ids: number[] = []\n  const newest = (): number => props.id', 'ids.push(newest())'))).toEqual([])
  })

  it('a value that a row makes for itself', () => {
    const row = '<For each={() => props.rows} by={(r) => r.id}>{(r) => { const seen = new Set<string>(); return <Button onPress={() => { seen.add(r.id) }}>r</Button> }}</For>'

    expect(warnings('kotlin', app('', 'console.log(1)', row))).toEqual([expect.stringContaining('`seen` is made in a callback that shows a row')])
  })

  it('a list with no type', () => {
    expect(() => transform(app('const log = []', "log.push('a')"), { target: 'kotlin' })).toThrow('Write it: `const log: string[] = []`')
  })
})

describe('an empty list that nothing changes', () => {
  it('has the type of its annotation', () => {
    const source = app('const none: Row[] = []', 'console.log(none.length)')

    expect(transform(source, { target: 'swift' }).code).toContain('let none: [Row] = []')
    expect(transform(source, { target: 'kotlin' }).code).toContain('val none: List<Row> = listOf()')
  })
})
