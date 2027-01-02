// The value a name has on iOS and Android is the one it has on the web, where two bindings have the same name: the nearer
// one is meant. Each case is a component that runs as JavaScript, as Swift and as Kotlin (component-run.ts).
import { describe, expect, it } from 'vitest'
import { runKotlinComponents, runSwiftComponents, runWebComponents } from './component-run'
import { canRunKotlinLite, canRunSwift } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const CASES = `import { computed, signal } from '@pyreon/reactivity'
import { For, type VNodeChild } from '@pyreon/core'
import { model } from '@pyreon/state-tree'
import { Button, Stack, Text } from '@pyreon/primitives'

interface Row { id: number; name: string }

const width = 100
const label = 'module'
const picked = signal(1)
let count = 7

// A prop beside a parameter of its name.
function Card(props: { id: number; name: string }) {
  const sum = signal(0)
  const add = (id: number): void => { sum.set(id + props.id) }

  return <Stack><Text>{sum()}</Text><Text>{[1, 2].map((id) => id + props.id).join(',')}</Text><Button onPress={() => { add(10) }}>x</Button></Stack>
}
export function CaseProp() { return <Card id={5} name="a" /> }

// A constant of the component beside a parameter of its name.
function Box(props: { n: number }) {
  const size = props.n * 2
  const grow = (size: number): number => size + 1

  return <Stack><Text>{size}</Text><Text>{grow(1)}</Text></Stack>
}
export function CaseConstant() { return <Box n={50} /> }

// A constant and a signal of the module beside a parameter, a local and a loop variable of their names.
export function CaseModule() {
  const out = signal('')
  const wide = (width: number): number => width + 1
  const press = (): void => {
    const width = 3
    const picked = [10, 20]
    let text = ''
    for (const label of ['a', 'b']) text += label + String(width) + String(picked.length)
    out.set(text)
  }

  return <Stack><Text>{out()}</Text><Text>{String(wide(1)) + label + String(width) + String(picked())}</Text><Button onPress={press}>x</Button></Stack>
}

// A signal beside a parameter of its name: the function gives the parameter back.
export function CaseSignal() {
  const total = signal(3)
  const twice = (total: number): number => total * 2

  return <Stack><Text>{total()}</Text><Text>{twice(4)}</Text><Button onPress={() => { total.update((total) => total + 1) }}>x</Button></Stack>
}

// A \`let\` of the module beside a local of its name.
export function CaseLet() {
  const out = signal(0)

  return <Stack><Text>{out()}</Text><Button onPress={() => { let count = 1; count += 1; out.set(count) }}>x</Button><Button onPress={() => { count += 1; out.set(count) }}>y</Button></Stack>
}

// Rows of a list beside a constant of the component.
export function CaseRows() {
  const row = 'none'
  const rows = signal<Row[]>([{ id: 1, name: 'a' }, { id: 2, name: 'b' }])

  return <Stack><Text>{row}</Text><For each={rows()} by={(row) => row.id}>{(row) => <Text>{row.name + String(row.id)}</Text>}</For></Stack>
}

// A computed beside the parameter of a callback.
export function CaseComputed() {
  const base = signal(2)
  const item = computed(() => base() * 10)

  return <Stack><Text>{[1, 2].map((item) => item + 1).join(',')}</Text><Text>{item()}</Text><Button onPress={() => { const item = base(); base.set(item + 1) }}>x</Button></Stack>
}

// A signal that starts from a prop, beside a parameter of the prop's name; the component also takes a function.
function Counter(props: { id: number; onPick: (n: number) => void }) {
  const first = signal<number>(props.id)
  const next = computed(() => [first()].map((id) => id + props.id).join(','))
  const pick = (id: number): void => { first.set(id + props.id); props.onPick(id) }

  return <Stack><Text>{next()}</Text><Button onPress={() => { pick(3) }}>x</Button></Stack>
}
export function CaseSeed() {
  const n = signal(1)

  return <Stack><Text>{n()}</Text><Counter id={n()} onPick={(k) => n.set(k)} /></Stack>
}

// The bodies of two computeds and a callback's index, beside signals and a constant of their names.
const i = 'module'
export function CaseTypes() {
  const first = computed(() => {
    const rows = 'abc'
    return rows.length
  })
  const second = computed(() => {
    const first = [1, 2]
    const words = 'a b'
    return first.length + words.length
  })
  const rows = signal([1, 2])
  const words = signal(['x'])
  const places = computed(() => rows().map((row, i) => i + 1))

  return <Stack><Text>{String(first() + second())}</Text><Text>{String(rows().length + words().length) + i}</Text><Text>{places().join(',')}</Text><Button onPress={() => { rows.set([...rows(), 3]) }}>x</Button></Stack>
}

// A name the compiler makes up is another one than the app's own.
function Marked(props: { id: number }) {
  const __pyreonProp_id = 1000
  const add = (id: number): number => id + props.id + __pyreonProp_id

  return <Text>{add(1)}</Text>
}
export function CaseMarked() {
  const id = signal(5)

  return <Stack><Marked id={id()} /><Button onPress={() => { id.set(6) }}>x</Button></Stack>
}

// A function that can throw, and one of the component with its name that cannot.
function half(x: number): number {
  if (x > 9) throw new Error('large')
  return x * 2
}
export function CaseThrowing() {
  const out = signal('')
  const half = (x: number): number => x + 1

  return <Stack><Text>{out()}</Text><Button onPress={() => { out.set(String(half(50))) }}>x</Button></Stack>
}

// A prop beside a name that is taken apart, one of a function inside the handler, of a block, of a \`catch\` and of a row.
function Shelf(props: { id: number; mark: (n: number) => VNodeChild }) {
  const items = signal<{ id: number }[]>([{ id: 1 }, { id: 2 }])
  const out = signal('')
  const press = (): void => {
    const before = props.id
    const { id } = items()[0]!
    const next = (k: number): number => { const id = k * 10; return id + props.id }
    let text = String(before) + ' ' + String(id) + ' ' + String(next(1))
    if (id > 0) {
      const id = 'in'
      text += ' ' + id + String(props.id)
    }
    try {
      throw new Error('bad')
    } catch (id) {
      text += ' ' + (id as Error).message + String(props.id)
    }
    out.set(text + ' ' + String(id + props.id))
  }

  return <Stack><Text>{out()}</Text><For each={items()} by={(id) => id.id}>{(id) => <Text>{id.id + props.id}</Text>}</For><For each={[3, 4]} by={(mark) => mark}>{(mark) => <Stack><Text>{mark}</Text>{props.mark(mark)}</Stack>}</For><Button onPress={press}>x</Button></Stack>
}
export function CaseNearer() { return <Shelf id={50} mark={(n) => <Text>{n * 2}</Text>} /> }

// A prop beside a parameter that a condition of two parts makes certain.
function Sure(props: { name: string }) {
  const both = (name: string | undefined, k: number): string => {
    if (name !== undefined && k > 1) return name + props.name

    return 'none'
  }

  return <Text>{both('ab', 2) + ' ' + both(undefined, 2)}</Text>
}
export function CaseCertain() { return <Sure name="four" /> }

// Props and parameters with the names of a function of the runtimes and of an export of the framework.
function Named(props: { compact: number; effect: number }) {
  const all = (compact: number, effect: number): number => compact * 100 + props.compact * 10 + effect + props.effect

  return <Stack><Text>{all(3, 4)}</Text><Text>{[1].map((effect) => effect + props.effect).join(',')}</Text></Stack>
}
export function CaseNamed() { return <Named compact={1} effect={2} /> }

// A default value sees the parameters before the props, the constants and the signals of their names.
function next(a: number, b: number = a + 1, c: number = b * 2): number { return a + b + c }
function above(width: number, top: number = width): number { return top - width }
function more(picked: number, step: number = picked): number { return picked * 10 + step }
function either(mode: Mode, other: Mode = mode): string { return mode + other }
function ran(n: number, run: (x: number) => number = (x) => x + n): number { return run(1) }
function kept(a: number, b: number | undefined = a): number { if (b === undefined) return 0; return a + b }
function told(a: number, b: number | undefined = a): number { return b === undefined ? 0 : a + b }
type Mode = 'grid' | 'list'
function Started(props: { a: number; text?: string }) {
  const by = signal(3)
  const add = (a: number, b: number = props.a): number => a + b
  const plus = (n: number, step: number = by() + props.a): number => n + step
  const named = (text: string, last: string | undefined = props.text): string => text + (last ?? '-')

  return <Stack><Text>{[add(1), add(1, 1), plus(1), plus(1, 1)].join(',')}</Text><Text>{named('x') + named('x', 'y')}</Text><Button onPress={() => { by.set(5) }}>x</Button></Stack>
}
export function CaseDefaults() {
  return <Stack><Text>{[next(1), next(1, 1), next(1, 1, 1), above(1), above(1, 3), more(4), more(4, 1), ran(5), ran(5, (x) => x * 7), kept(1), kept(1, 5), told(1), told(1, 5)].join(',')}</Text><Text>{either('grid') + either('grid', 'list')}</Text><Started a={100} text="z" /><Started a={100} /></Stack>
}

// A constant whose value reads a prop, a signal and what the file declares, beside nearer bindings of those names.
function Fixed(props: { a: number; mode?: string; save: (x: number) => string }) {
  const n = signal(7)
  const out = signal(0)
  const k = props.a + 1
  const twice = k * 2
  const wide = width + above(1, 3)
  const seen = n() + 1
  const list = [props.a, 2]
  const size = { w: props.a, h: 2 }
  const rates: Record<string, number> = { x: props.a }
  const save = props.save
  const mode = props.mode ?? 'none'
  const near = (a: number): number => a + k
  const byDefault = (a: number, b: number = twice): number => a + b
  const file = (width: number, above: number): number => width + above + wide
  const state = (n: number): number => n + seen
  const local = (c: number): number => { const a = 5; return a + k + c }
  const loop = (c: number): number => {
    let sum = c
    for (const a of list) sum += a + k

    return sum
  }
  const both = (a: number, mode: string): string => mode + (a > size.w ? 'more' : 'less') + String(list.length)
  const told = (a: string): string => (mode === 'none' ? a : a + mode)
  const given = (props: number): string => save(props) + String(props + k)
  const rate = (a: string): number => rates[a] ?? 0
  const row = computed(() => [1, 2].map((a) => a + k).join('-'))

  return <Stack><Text>{[near(1), byDefault(1), byDefault(1, 2), file(1, 2), state(1), local(1), loop(1), rate('x')].join(',')}</Text><Text>{both(1, 'x') + told('y') + given(1)}</Text><Text>{row()}</Text><Text>{out()}</Text><For each={[3, 4]} by={(a) => a}>{(a) => <Stack><Text>{a + k}</Text><Button onPress={() => { const b = a + k; out.set(b) }}>x</Button></Stack>}</For></Stack>
}
export function CaseConstants() { return <Fixed a={100} save={(x) => 's' + String(x)} /> }

// What the file declares beside the members of a model with the same names: a model reads its own through \`self\`.
const rate = 100
const shown = signal(7)
function plus(x: number): number { return x + 1 }
const bag = model({ state: { out: 0, rate: 2, shown: 3 } })
  .views((self) => ({ all: () => self.out() + rate + shown() + plus(1) + self.rate() + self.shown() }))
  .actions((self) => ({
    plus: (by: number): void => { self.rate.set(self.rate() + by) },
    take: (): void => { self.out.set(plus(rate) + shown()) },
  }))
  .create()
export function CaseModel() {
  return <Stack><Text>{bag.all()}</Text><Button onPress={() => { bag.plus(10) }}>x</Button><Button onPress={() => { bag.take() }}>y</Button></Stack>
}

// A function of the file, called and handed on, beside a prop of its name.
function Twin(props: { plus: number }) { return <Text>{[1, 2].map(plus).join(',') + ' ' + String(plus(props.plus))}</Text> }
export function CaseHanded() { return <Twin plus={8} /> }

// A \`let\` of the file beside a prop of its name, where the name is also a word of an accessor on iOS or Android.
let value = 1
let newValue = 2
let field = 3
function Words(props: { value: number; newValue: number; field: number }) {
  const out = signal('')

  return <Stack><Text>{out()}</Text><Button onPress={() => { value += props.value; newValue += props.newValue; field += props.field; out.set([value, newValue, field].join(',')) }}>x</Button></Stack>
}
export function CaseWords() { return <Words value={10} newValue={20} field={30} /> }`

const web = runWebComponents(CASES)

describe('a name means the nearest binding on every target', () => {
  it('on the web', () => {
    expect(web).toEqual({
      CaseProp: ['0|6,7', '15|6,7'],
      CaseConstant: ['100|2'],
      CaseModule: ['|2module1001', 'a32b32|2module1001'],
      CaseSignal: ['3|8', '4|8'],
      CaseLet: ['0', '2', '8'],
      CaseRows: ['none|a1|b2'],
      CaseComputed: ['2,3|20', '2,3|30'],
      CaseSeed: ['1|2', '3|7'],
      CaseTypes: ['8|3module|1,2', '8|4module|1,2,3'],
      CaseMarked: ['1006', '1007'],
      CaseThrowing: ['', '51'],
      CaseNearer: ['|51|52|3|6|4|8', '50 1 60 in50 bad50 51|51|52|3|6|4|8'],
      CaseCertain: ['abfour none'],
      CaseNamed: ['316|3'],
      CaseDefaults: ['7,4,3,0,2,44,41,6,7,2,6,2,6|gridgridgridlist|101,2,104,2|xzxy|101,2,104,2|x-xy', '7,4,3,0,2,44,41,6,7,2,6,2,6|gridgridgridlist|101,2,106,2|xzxy|101,2,104,2|x-xy', '7,4,3,0,2,44,41,6,7,2,6,2,6|gridgridgridlist|101,2,106,2|xzxy|101,2,106,2|x-xy'],
      CaseConstants: ['0', '104', '105'].map((out) => `102,203,3,105,9,107,305,100|xless2ys1102|102-103|${out}|104|105`),
      CaseModel: ['114', '124', '232'],
      CaseHanded: ['2,3 9'],
      CaseWords: ['', '11,22,33'],
    })
  })
  it.skipIf(!canRunSwift())('on iOS', () => {
    expect(runSwiftComponents(CASES)).toEqual(web)
  }, 180_000)
  it.skipIf(!canRunKotlinLite())('on Android', () => {
    expect(runKotlinComponents(CASES)).toEqual(web)
  }, 180_000)
})

describe('a constant that is a member of the view on iOS', () => {
  it('needs a type that the compiler knows', () => {
    const source = `import { Text } from '@pyreon/primitives'
export function Card(props: { a: number; list: number[] }) {
  const found = props.a > 1 ? props.list : props.a
  const named = (a: number): string => a + String(found)
  return <Text>{named(1)}</Text>
}`
    expect(transform(source, { target: 'swift', filename: 'App.tsx' }).warnings).toEqual([expect.stringMatching(/^The constant `found` is read where something nearer has a name that its value reads.*another name\.$/)])
    expect(transform(source.replaceAll('(a: number)', '(b: number)').replace('a + String(', 'b + String('), { target: 'swift', filename: 'App.tsx' }).warnings).toEqual([])
  })
})

// Members that a view or a model has on its own natively, beside bindings of the app with their names.
const MEMBERS = `import { signal } from '@pyreon/reactivity'
import { model } from '@pyreon/state-tree'
import { Button, Stack, Text } from '@pyreon/primitives'

const self = 5
const total = 100
function plus(x: number): number { return x + self }
const bag = model({ state: { count: 1, total: 2 } })
  .views((self) => ({ twice: () => self.count() * 2, all: () => self.total() + total }))
  .actions((self) => ({
    add: (count: number): void => { self.count.set(self.count() + count) },
    addAll: (list: number[]): void => { list.forEach((total) => { self.total.set(self.total() + total) }) },
  }))
  .create()
const first = bag.all()

export function App() {
  const id = signal(1)

  return <Stack><Text>{bag.count() + plus(1) + self + total + first}</Text><Button onPress={() => { bag.add(id()) }}>x</Button></Stack>
}`

describe('a name of the app beside a native member of its name', () => {
  const swift = transform(MEMBERS, { target: 'swift', filename: 'App.tsx' })
  const kotlin = transform(MEMBERS, { target: 'kotlin', filename: 'App.tsx' })

  it('reads the member of the model through its receiver', () => {
    expect(swift.code).toContain('self.count = pyreonAdd(self.count, count)')
    expect(swift.code).toContain('self.total = pyreonAdd(self.total, total)')
    expect(kotlin.code).toContain('this@PyreonModel_bag.count = pyreonAdd(this@PyreonModel_bag.count, count)')
    expect(kotlin.code).toContain('this@PyreonModel_bag.total = pyreonAdd(this@PyreonModel_bag.total, total)')
  })
  it('reads what the file declares, also while the file starts', () => {
    expect(swift.code).toContain('var all: Int { pyreonAdd(total, __pyreonFn_total) }')
    expect(swift.code).toContain('private let __pyreonFn_total = total')
    expect(kotlin.code).toContain('val all get() = pyreonAdd(total, __pyreonFn_total)')
    // `first` gets its value before the alias does, so the alias is one that has none of its own.
    expect(kotlin.code).toContain('private val __pyreonFn_total by ::total')
  })
  it('builds', () => {
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    expect(validateSwiftWithStubs(swift.code).error ?? '').toBe('')
    expect(validateKotlin(kotlin.code).error ?? '').toBe('')
  }, 180_000)
})
