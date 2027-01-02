// What makes an `effect` run again: whatever it reads WHILE IT RUNS ITSELF, on every platform.
//
// The web finds that out by running the effect, the compiler by reading the source. So each shape below is written once
// and measured twice: the web runs it with the real signals and says whether a change of `n` runs the effect again, the
// compiler says which triggers it wrote for iOS and Android. A shape where the two differ on purpose says so.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { batch, computed, effect, signal, untrack } from '../../../../core/reactivity/src/index'
import { createI18n } from '../../../../fundamentals/i18n/src/create-i18n'
import { createMachine } from '../../../../fundamentals/machine/src/machine'
import { model } from '../../../../fundamentals/state-tree/src/index'
import { defineStore } from '../../../../fundamentals/store/src/index'
import { effectUse } from '../effect-deps'
import { NO_FILE } from '../effect-names'
import { parsePyreon, transform } from './first-party-plugins'

const HEAD = `import { Text } from '@pyreon/primitives'
import { batch, computed, effect, signal, untrack } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { createI18n } from '@pyreon/i18n'
import { createMachine } from '@pyreon/machine'
`

/** A component with one effect. `n` is the value that changes: a signal of the component, unless `props` or `top` has it. */
interface Shape {
  /** Of the file, above the component. */
  readonly top?: string
  readonly props?: string
  /** Of the component, above the effect. */
  readonly before?: string
  readonly effect: string
  /** Files next to it, by name. */
  readonly files?: Readonly<Record<string, string>>
  /** The native triggers, `n` when left out. A file's own state is written `state.<name>`, whatever its object is called. */
  readonly triggers?: readonly string[]
}

function sourceOf(shape: Shape): string {
  const own = shape.props === undefined && !/\bn\b/.test(shape.top ?? '') ? 'const n = signal(1); ' : ''

  return `${HEAD}${shape.top ?? ''}
export function App(${shape.props ?? ''}) {
  ${own}const log = signal(0); const other = signal(0); const on = signal(false)
  ${shape.before ?? ''}
  effect(() => { ${shape.effect} })
  return <Text>{log()}{other()}</Text>
}
`
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * Does the web run the effect again when the value changes? The change is what the component does in `onMount`, or else a
 * new value for the signal that starts with 1 (each shape has one).
 */
async function runsAgainOnTheWeb(shape: Shape): Promise<boolean> {
  let runs = 0
  const stops: (() => void)[] = []
  const mounts: (() => void)[] = []
  const changing: { set: (value: number) => void }[] = []
  const made = <T,>(value: T) => {
    const s = signal(value)
    if (value === 1) changing.push(s as never)

    return s
  }
  const counted = (run: () => unknown): void => {
    stops.push(effect(() => { runs++; return run() as never }).dispose)
  }
  const packages: Record<string, object> = {
    '@pyreon/primitives': { Text: 'Text' },
    '@pyreon/reactivity': { batch, computed, effect: counted, signal: made, untrack },
    '@pyreon/core': { onMount: (run: () => void) => mounts.push(run) },
    '@pyreon/store': { defineStore },
    '@pyreon/state-tree': { model },
    '@pyreon/i18n': { createI18n },
    '@pyreon/machine': { createMachine },
  }
  const loaded: Record<string, Record<string, unknown>> = {}
  const load = (file: string, source: string): Record<string, unknown> => {
    if (loaded[file] !== undefined) return loaded[file]
    const exports: Record<string, unknown> = (loaded[file] = {})
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
    })
    const need = (name: string): object => packages[name] ?? load(`${name.slice(2)}.tsx`, shape.files![`${name.slice(2)}.tsx`]!)
    new Function('exports', 'require', 'h', 'window', outputText)(exports, need, () => null, { addEventListener() {} })

    return exports
  }
  const App = load('App.tsx', sourceOf(shape)).App as (props: object) => void
  const given = shape.props === undefined ? undefined : made(1)
  // A prop the parent feeds from a signal is a getter, as the compiler writes it.
  App({ get n() { return given!() }, get count() { return given!() }, get items() { return [given!()] }, get name() { return `${given!()}` }, get open() { return given!() }, get: () => given!(), start() {}, run: (f: () => number) => f(), all: (list: (() => number)[]) => list.map((f) => f()) })
  await sleep(5)
  const before = runs
  if (mounts.length > 0) for (const run of mounts) run()
  else for (const s of changing) s.set(2)
  await sleep(5)
  for (const stop of stops) stop()

  return runs > before
}

let dir = ''
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'pyreon-effect-triggers-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

let folders = 0

/** The triggers the compiler wrote for the effect, and what it warned about. */
const natively = (shape: Shape, target: 'swift' | 'kotlin') => nativelyOf({ 'App.tsx': sourceOf(shape), ...shape.files }, target)

function nativelyOf(files: Record<string, string>, target: 'swift' | 'kotlin'): { triggers: string[]; warnings: readonly string[] } {
  const folder = join(dir, String(folders++))
  mkdirSync(folder)
  for (const [name, source] of Object.entries(files)) writeFileSync(join(folder, name), source)
  const compiled = Object.entries(files).map(([name, source]) => transform(source, { target, filename: join(folder, name) }))
  const { code, warnings } = compiled[0]!
  const found =
    target === 'swift'
      ? [...code.matchAll(/\.onChange\(of: (.+?)\) \{ (?:try! )?__pyEffect\d/g)].map((m) => m[1]!)
      : [...code.matchAll(/DisposableEffect\((.+?)\) \{\n\s*__pyEffect\d/g)].flatMap((m) => m[1]!.split(', ')).filter((key) => key !== 'Unit')
  expect(code, 'the effect is in the output').toMatch(/fun(?:c)? __pyEffect\d\(\)/)
  // A word of the target language stands in backticks.
  const triggers = found.map((written) => {
    const path = written.replaceAll('`', '')
    const [, owner, name] = /^(PyreonModuleState\w*)(?:\.shared)?\.(\w+)$/.exec(path) ?? []
    if (owner === undefined) return path.replace('.shared.', '.').replace(/^String\(describing: (.+)\)$/, '$1')
    // The object is one that a file of this app declares: its own, or the one next to it.
    expect(compiled.some((file) => new RegExp(`(?:class|object) ${owner}\\b`).test(file.code)), `${owner} is declared`).toBe(true)

    return `state.${name}`
  })

  return { triggers, warnings }
}

const LOAD = 'const load = async () => 1'

const RUN = '{ run: (f: () => number) => void }'
const ITEM = 'interface Item { size: number; next?: Item; left?: Item; right?: Item }'
const FIRST = 'const first: Item = { size: 1, next: { size: 2 } }'

const DOOR = `const door = createMachine({ initial: 'closed', states: { closed: { on: { PRESS: 'open' } }, open: { on: { SHUT: 'closed', LOCK: 'closed' } } } })`
const PRESSED = `onMount(() => { door.send('PRESS') })`
const TEXTS = `const i18n = createI18n({ locale: 'en', messages: { en: { hello: 'Hello', books_other: '{{count}} books' }, cs: { hello: 'Ahoj', books_other: '{{count}} knih' } } })`
const SPOKEN = `onMount(() => { i18n.locale.set('cs') })`

/** What an effect can ask a machine or an i18n instance: every answer follows the one state behind it, and is another number after the change. */
const ASKED: Record<string, readonly [made: string, change: string, asked: string, trigger: string]> = {
  'the state of a machine': [DOOR, PRESSED, 'door().length', 'door.state'],
  'whether a machine is in a state': [DOOR, PRESSED, "door.matches('open') ? 1 : 0", 'door.state'],
  'whether a machine can': [DOOR, PRESSED, "door.can('PRESS') ? 1 : 0", 'door.state'],
  'the next events of a machine': [DOOR, PRESSED, 'door.nextEvents().length', 'door.state'],
  'the language': [TEXTS, SPOKEN, "i18n.locale() === 'en' ? 1 : 0", 'i18n.locale'],
  'a text': [TEXTS, SPOKEN, "i18n.t('hello').length", 'i18n.locale'],
  'a text with values': [TEXTS, SPOKEN, "i18n.t('books', { count: 5 }).length", 'i18n.locale'],
}

const ASKED_SHAPES = Object.fromEntries(
  Object.entries(ASKED).flatMap(([name, [made, change, asked, trigger]]): [string, Shape][] => [
    [`${name}, made in the component`, { before: `${made}; ${change}`, effect: `log.set(${asked})`, triggers: [trigger] }],
    [`${name}, made in the file`, { top: made, before: change, effect: `log.set(${asked})`, triggers: [trigger] }],
    [`${name}, asked by a function of the file`, { top: `${made}\nfunction ask(): number { return ${asked} }`, before: change, effect: 'log.set(ask())', triggers: [trigger] }],
    [`${name}, in a computed`, { top: `${made}\nfunction ask(): number { return ${asked} }`, before: `${change}; const answer = computed(() => ask())`, effect: 'log.set(answer())', triggers: ['answer'] }],
  ]),
)

/** The effect reads it while it runs itself. */
const RUNS_AGAIN: Record<string, Shape> = {
  'a read in the body': { effect: 'log.set(n())' },
  'forEach': { effect: '[1, 2].forEach((x) => { log.set(n() + x) })' },
  'forEach with a local': { effect: '[1, 2].forEach((x) => { const y = n(); log.set(y + x) })' },
  'map': { effect: 'log.set([1, 2].map((x) => x + n()).length)' },
  'a function defined there and called': { effect: 'const f = () => n(); log.set(f())' },
  'a function of the component': { before: 'const f = () => n()', effect: 'log.set(f())' },
  'a function that calls another': { before: 'const f = () => n(); const g = () => f() + 1', effect: 'log.set(g())' },
  'a function of the file': { top: 'const n = signal(1)\nfunction total(): number { return n() * 2 }', effect: 'log.set(total())', triggers: ['state.n'] },
  'batch': { effect: 'batch(() => { log.set(n()) })' },
  'batch with a local': { effect: 'batch(() => { const y = n(); log.set(y) })' },
  'an async function, before its first await': { before: 'const load = async () => { other.set(1) }; const g = async () => { log.set(n()); await load() }', effect: 'g()' },
  'an async function that only awaits in a branch': {
    before: 'const load = async () => { other.set(1) }; const g = async () => { if (on()) await load(); log.set(n()) }',
    effect: 'g()',
    triggers: ['on', 'n'],
  },
  'a function that is called and also given to setTimeout': { effect: 'const f = () => { log.set(n()) }; f(); setTimeout(f, 1)' },
  'a function that calls itself': { before: 'const down = (k: number): number => k <= 0 ? n() : down(k - 1)', effect: 'log.set(down(3))' },
  'two functions that call each other': {
    before: 'function even(k: number): boolean { return k === 0 ? n() > 0 : odd(k - 1) }\n  function odd(k: number): boolean { return k === 0 ? false : even(k - 1) }',
    effect: 'if (even(4)) log.set(1)',
  },
  'a callback for a function that calls it': { before: 'const run = (cb: () => number): number => cb()', effect: 'log.set(run(() => n()))' },
  'a default of a parameter': { before: 'const f = (k: number = n()): number => k', effect: 'log.set(f())' },
  'a computed': { before: 'const twice = computed(() => n() * 2)', effect: 'log.set(twice())', triggers: ['twice'] },
  'a computed with a body': { before: 'const twice = computed(() => { const x = n(); return x * 2 })', effect: 'log.set(twice())', triggers: ['twice'] },
  'a computed of the file': { top: 'const n = signal(1)\nconst twice = computed(() => n() * 2)', effect: 'log.set(twice())', triggers: ['state.twice'] },
  'a condition': { effect: 'if (n() > 1) log.set(1)' },
  'a loop that breaks': { effect: 'for (const x of [1, 2, 3]) { if (x > 2) break; log.set(n() + x) }' },
  'a loop that skips one': { effect: 'for (const x of [1, 2, 3]) { if (x === 2) continue; log.set(n() + x) }' },
  'the end of a loop': { effect: 'for (let i = 0; i < n(); i++) { other.set(i) }' },
  'a finally block': { effect: 'try { other.set(1) } finally { log.set(n()) }' },
  'a function put into a variable': { effect: 'let f = () => 0; f = () => n(); log.set(f())' },
  'a function that a condition picks': { before: 'const f = () => n(); const g = () => n() * 2', effect: 'log.set((on() ? f : g)())', triggers: ['on', 'n'] },
  'a signal given to a function': { before: 'const read = (s: () => number): number => s()', effect: 'log.set(read(n))' },
  'a signal of the file given to a function': { top: 'const n = signal(1)', before: 'const read = (s: () => number): number => s()', effect: 'log.set(read(n))', triggers: ['state.n'] },
  'a signal under a second name': { before: 'const same = n', effect: 'log.set(same())' },
  'a signal of the file under a second name': { top: 'const n = signal(1)', before: 'const same = n', effect: 'log.set(same())', triggers: ['state.n'] },
  'the props under a second name': { props: 'props: { n: number }', before: 'const given = props', effect: 'log.set(given.n)' },
  'a prop': { props: 'props: { n: number }', effect: 'log.set(props.n)' },
  'a method of a prop': { props: 'props: { items: number[] }', effect: 'log.set(props.items.map((x) => x + 1).length)', triggers: ['items'] },
  'a text prop': { props: 'props: { name: string }', effect: 'log.set(props.name.trim().length)', triggers: ['name'] },
  'a prop or, without it, state of the file': {
    top: 'const n = signal(1)',
    props: 'props: { size?: number }',
    effect: 'log.set(props.size ?? n())',
    triggers: ['size', 'state.n'],
  },
  'a prop whose name is a word of Swift': { props: 'props: { open: number }', effect: 'log.set(props.open)', triggers: ['open'] },
  'a signal whose name is a word of Kotlin': { before: 'const object = signal(1)', effect: 'log.set(object())', triggers: ['object'] },
  'a prop read by a function': { props: 'props: { n: number }', before: 'const f = () => props.n * 2', effect: 'log.set(f())' },
  'an action of a store': {
    top: "const useCart = defineStore('triggers-cart', () => { const n = signal(1); const twice = () => n() * 2; return { n, twice } })",
    before: 'const cart = useCart()',
    effect: 'log.set(cart.store.twice())',
    triggers: ['PyreonStore_triggers_cart.n'],
  },
  'a callback for a prop that was taken apart': { props: `{ run }: ${RUN}`, before: 'const n = signal(1)', effect: 'run(() => n())' },
  'a callback for a function that can be such a prop': {
    props: `{ run }: ${RUN}`,
    before: 'const n = signal(1); const mine = (f: () => number) => { other.set(f()) }',
    effect: 'const go = on() ? mine : run; go(() => n())',
    triggers: ['on', 'n'],
  },
  'a callback for a parameter that holds such a prop': {
    props: `{ run }: ${RUN}`,
    before: 'const n = signal(1); const twice = (g: (f: () => number) => void) => { g(() => n()) }',
    effect: 'twice(run)',
  },
  'callbacks in a list, for such a prop': { props: '{ all }: { all: (list: (() => number)[]) => void }', before: 'const n = signal(1)', effect: 'all([() => 2, () => n()])' },
  'a signal given to such a prop': { props: `{ run }: ${RUN}`, before: 'const n = signal(1)', effect: 'run(n)' },
  'a function that the next round calls, for-of': { effect: 'let f = () => other(); for (const x of [1, 2]) { log.set(f() + x); f = () => n() }', triggers: ['other', 'n'] },
  'a function that the next round calls, for': { effect: 'let f = () => other(); for (let i = 0; i < 2; i++) { log.set(f() + i); f = () => n() }', triggers: ['other', 'n'] },
  'a function that the next round calls, while': { effect: 'let f = () => other(); let k = 0; while (k < 2) { log.set(f()); f = () => n(); k = k + 1 }', triggers: ['other', 'n'] },
  'a function that the next round calls, do-while': { effect: 'let f = () => other(); let k = 0; do { log.set(f()); f = () => n(); k = k + 1 } while (k < 2)', triggers: ['other', 'n'] },
  'a function that the next round calls, forEach': { effect: 'let f = () => other(); [1, 2].forEach((x) => { log.set(f() + x); f = () => n() })', triggers: ['other', 'n'] },
  'a function that the condition of the next round calls': { effect: 'let f = () => other(); while (f() < 1) { f = () => n() }', triggers: ['other', 'n'] },
  'a function that comes around in two rounds': { effect: 'let f = () => 0; let g = () => 0; for (const x of [1, 2, 3]) { log.set(f() + x); f = g; g = () => n() }' },
  'a function that keeps what a round had': { effect: 'let f = () => 0; let h = () => 0; for (const x of [1, 2, 3]) { const g = h; log.set(f() + x); f = () => g(); h = () => n() }' },
  'a function that the next call calls': { effect: 'let f = () => other(); const step = () => { log.set(f()); f = () => n() }; step(); step()', triggers: ['other', 'n'] },
  'a function that the next call of itself calls': {
    effect: 'let f = () => other(); const step = (k: number) => { log.set(f()); f = () => n(); if (k > 0) step(k - 1) }; step(1)',
    triggers: ['other', 'n'],
  },
  'functions in a list': { effect: 'for (const f of [() => 2, () => n()]) log.set(f())' },
  'signals in a list': { effect: '[other, n].forEach((s) => { log.set(s()) })', triggers: ['other', 'n'] },
  'signals in a list of the component': { before: 'const both = [other, n]', effect: 'both.forEach((s) => { log.set(s()) })', triggers: ['other', 'n'] },
  'a function put into a list': { effect: 'const all: (() => number)[] = []; all.push(() => n()); for (const f of all) log.set(f())' },
  'a list that is copied into itself': { effect: 'let all = [() => 2]; for (const x of [1, 2]) { all = [...all, () => n() + x] } for (const f of all) log.set(f())' },
  'a function set after its declaration': { effect: 'let f: () => number; f = () => n(); log.set(f())' },
  'a function that is there for sure': { effect: 'const f: (() => number) | undefined = () => n(); log.set(f!())' },
  'signals in a list, in a sum': { effect: 'log.set([other, n].reduce((sum, s) => sum + s(), 0))', triggers: ['other', 'n'] },
  'a signal of the file given to such a prop': { top: 'const n = signal(1)', props: `{ run }: ${RUN}`, effect: 'run(n)', triggers: ['state.n'] },
  'an action of a store given to such a prop': {
    top: "const useTill = defineStore('triggers-till', () => { const n = signal(1); const twice = () => n() * 2; return { n, twice } })",
    props: `{ run }: ${RUN}`,
    before: 'const till = useTill()',
    effect: 'run(till.store.twice)',
    triggers: ['PyreonStore_triggers_till.n'],
  },
  'a signal under a name in brackets': { effect: "const o = { a: n, b: other }; log.set(o['a']())" },
  'a signal put into an object later': { effect: 'const o = { a: other }; o.a = n; log.set(o.a())', triggers: ['n', 'other'] },
  'a chain, walked in a loop': { top: ITEM, before: FIRST, effect: 'let item: Item | undefined = first; while (item) { log.set(item.size + n()); item = item.next }' },
  'a chain, walked by a function that calls itself': {
    top: ITEM,
    before: `${FIRST}; const walk = (item: Item | undefined): void => { if (item) { log.set(item.size + n()); walk(item.next) } }`,
    effect: 'walk(first)',
  },
  'a tree': {
    top: ITEM,
    before: `${FIRST}; const walk = (item: Item | undefined): void => { if (item) { walk(item.next); walk(item.left); log.set(item.size + n()); walk(item.right) } }`,
    effect: 'walk(first)',
  },
  'a chain that is made in a loop and handed on': {
    top: `${ITEM}; const n = signal(1)`,
    props: '{ start }: { start: (item: Item) => void }',
    before: FIRST,
    effect: 'let item: Item = first; for (const size of [1, 2]) item = { size, next: item }; start(item); log.set(n())',
    triggers: ['state.n'],
  },
  'a list made from itself': { effect: 'let all = [() => other()]; all = [all[0]!, () => n()]; for (const f of all) log.set(f())', triggers: ['other', 'n'] },
  'a signal next to a spread': { effect: 'const base = { a: other, b: n }; const o = { ...base, a: log }; other.set(o.b())' },
  'a signal in an object': { effect: 'const o = { a: n, b: other }; log.set(o.a())' },
  'a signal that a condition picks': { effect: 'const s = on() ? other : n; log.set(s())', triggers: ['on', 'other', 'n'] },
  'a signal that a condition picks in the component': { before: 'const s = log.peek() > 0 ? other : n', effect: 'log.set(s())', triggers: ['other', 'n'] },
  'a store taken apart': {
    top: "const useBag = defineStore('triggers-bag', () => { const n = signal(1); const twice = () => n() * 2; return { n, twice } })",
    before: 'const { store } = useBag()',
    effect: 'log.set(store.twice())',
    triggers: ['PyreonStore_triggers_bag.n'],
  },
  'an action of a store that calls another': {
    top: "const useBill = defineStore('triggers-bill', () => { const n = signal(1); const sum = signal(0); const twice = () => n() * 2; const save = () => { sum.set(twice()) }; return { n, sum, save } })",
    before: 'const bill = useBill()',
    effect: 'bill.store.save()',
    triggers: ['PyreonStore_triggers_bill.n'],
  },
  'a method of a model': {
    top: 'const counter = model({ state: { n: 0 } }).views((self) => ({ twice: () => self.n() * 2 })).actions((self) => ({ read: () => self.twice() + 1, grow: () => { self.n.set(3) } })).create()',
    before: 'onMount(() => { counter.grow() })',
    effect: 'log.set(counter.read())',
    triggers: ['PyreonModel_counter.twice'],
  },
  'a function of another file': {
    top: "import { total } from './other'\n",
    effect: 'log.set(total())',
    files: { 'other.tsx': "import { signal } from '@pyreon/reactivity'\nconst n = signal(1)\nexport function total(): number { return n() * 2 }\n" },
    triggers: ['state.n'],
  },
  'an action of a store in another file': {
    top: "import { useShop } from './shop'\n",
    before: 'const shop = useShop()',
    effect: 'log.set(shop.store.twice())',
    files: {
      'shop.tsx':
        "import { signal } from '@pyreon/reactivity'\nimport { defineStore } from '@pyreon/store'\nexport const useShop = defineStore('triggers-shop', () => { const n = signal(1); const twice = () => n() * 2; return { n, twice } })\n",
    },
    triggers: ['PyreonStore_triggers_shop.n'],
  },
}

/** Something else runs it, later or never. */
const DOES_NOT: Record<string, Shape> = {
  'an event that is sent to a machine': { before: `${DOOR}; ${PRESSED}`, effect: "door.send('PRESS')" },
  'a machine that is asked later': { top: DOOR, before: PRESSED, effect: "setTimeout(() => { if (door.matches('open')) log.set(1) }, 1)" },
  'setTimeout': { effect: 'setTimeout(() => { log.set(n()) }, 1)' },
  'setTimeout with a function of the component': { before: 'const f = () => { log.set(n()) }', effect: 'setTimeout(f, 1)' },
  'setTimeout inside a function that is called': { before: 'const soon = () => { setTimeout(() => { log.set(n()) }, 1) }', effect: 'soon()' },
  'setInterval': { effect: 'const t = setInterval(() => { log.set(n()) }, 1); setTimeout(() => clearInterval(t), 3)' },
  'queueMicrotask': { effect: 'queueMicrotask(() => { log.set(n()) })' },
  'then': { before: LOAD, effect: 'load().then((v) => { log.set(n() + v) })' },
  'catch': { before: LOAD, effect: 'load().catch(() => { log.set(n()) })' },
  'finally': { before: LOAD, effect: 'load().finally(() => { log.set(n()) })' },
  'an async function, after its first await': { before: 'const load = async () => { other.set(1) }; const g = async () => { await load(); log.set(n()) }', effect: 'g()' },
  'an async function, after an await in both branches': {
    before: 'const load = async () => { other.set(1) }; const g = async () => { if (log.peek() > 0) { await load() } else { await load() } log.set(n()) }',
    effect: 'g()',
  },
  'an async function, after an await in every case': {
    before: 'const load = async () => { other.set(1) }; const g = async () => { switch (log.peek()) { case 1: await load(); break; default: await load() } log.set(n()) }',
    effect: 'g()',
  },
  'an async function, after an await in an argument': {
    before: 'const load = async () => 1; const add = (a: number, b: number): number => a + b; const g = async () => { log.set(add(await load(), n())) }',
    effect: 'g()',
  },
  'a function that is only defined there': { effect: 'const f = () => { log.set(n()) }; other.set(1)' },
  'a function in a list that nobody calls': { effect: 'const all = [() => n()]; log.set(all.length)' },
  'a callback that is kept, next to one that is called': {
    before: 'const both = (now: () => number, later: () => void) => { log.set(now()); setTimeout(later, 1) }',
    effect: 'both(() => 2, () => { log.set(n()) }); both(() => 3, () => { other.set(n()) })',
  },
  'a function that is kept for later': { before: 'let later: (() => void) | null = null', effect: 'later = () => { log.set(n()) }' },
  'an event listener': { effect: "window.addEventListener('resize', () => { log.set(n()) })" },
  'the answer to an event, in options': {
    top: 'const n = signal(1)',
    props: 'props: { start: (options: { onDone: () => void }) => void }',
    effect: 'props.start({ onDone: () => { log.set(n()) } })',
  },
  'untrack': { effect: 'untrack(() => { log.set(n()) })' },
  'untrack around a function': { before: 'const f = () => n()', effect: 'log.set(untrack(() => f()))' },
  'peek': { effect: 'log.set(n.peek())' },
  'peek in a function': { before: 'const f = () => n.peek()', effect: 'log.set(f())' },
  'the cleanup': { effect: 'other.set(1); return () => { log.set(n()) }' },
  'a callback for a function that keeps it': { before: 'const soon = (cb: () => void) => { setTimeout(cb, 1) }', effect: 'soon(() => { log.set(n()) })' },
  'a default that is not needed': { before: 'const f = (k: number = n()): number => k', effect: 'log.set(f(2))' },
  'a parameter with the same name': { before: 'const f = (n: number): number => n + 1', effect: 'log.set(f(2))' },
  'a local with the same name': { effect: 'const n = () => 2; log.set(n())' },
  'a prop kept in a const': { props: 'props: { n: number }', before: 'const first = props.n', effect: 'log.set(first)' },
  'a prop taken apart in the parameter': { props: '{ n }: { n: number }', effect: 'log.set(n)' },
  'one with the name of a function of a package': { props: '{ count }: { count: number }', effect: 'log.set(count)' },
  'one under another name': { props: '{ n: size }: { n: number }', effect: 'log.set(size)' },
  'one with a default': { props: '{ n = 3 }: { n?: number }', effect: 'log.set(n)' },
}

/**
 * The web tracks what really ran. The compiler has to list a read behind a branch, or the effect would miss a change once
 * the branch is taken; so natively it can run once more than on the web, and finds the branch not taken again.
 */
const ONLY_NATIVELY: Record<string, Shape> = {
  'behind if': { effect: 'if (on()) log.set(n())', triggers: ['on', 'n'] },
  'behind &&': { effect: 'on() && log.set(n())', triggers: ['on', 'n'] },
  'in one half of a ternary': { effect: 'log.set(on() ? n() : 0)', triggers: ['on', 'n'] },
  'after an early return': { effect: 'if (!on()) return; log.set(n())', triggers: ['on', 'n'] },
  'behind a switch': { effect: 'switch (log.peek()) { case 5: other.set(n()); break; default: break }' },
  'in a function behind if': { before: 'const f = () => { if (on()) log.set(n()) }', effect: 'f()', triggers: ['on', 'n'] },
  'a prop behind if': { props: 'props: { n: number }', effect: 'if (on()) log.set(props.n)', triggers: ['on', 'n'] },
  'in the message of an error': { effect: 'if (on()) throw new Error(`${n()}`)', triggers: ['on', 'n'] },
  'in a list that is empty': { before: 'const none: number[] = []', effect: 'none.forEach((x) => { log.set(n() + x) })' },
}

const TARGETS = ['swift', 'kotlin'] as const

describe('an effect runs again when something it read while it ran itself changes', () => {
  describe.each([...Object.entries(RUNS_AGAIN), ...Object.entries(ASKED_SHAPES)])('%s', (_, shape) => {
    it('web', async () => expect(await runsAgainOnTheWeb(shape)).toBe(true))
    it.each(TARGETS)('%s', (target) => expect(natively(shape, target)).toEqual({ triggers: shape.triggers ?? ['n'], warnings: [] }))
  })
})

describe('and not when something else reads it', () => {
  describe.each(Object.entries(DOES_NOT))('%s', (_, shape) => {
    it('web', async () => expect(await runsAgainOnTheWeb(shape)).toBe(false))
    it.each(TARGETS)('%s', (target) => expect(natively(shape, target).triggers).toEqual([]))
  })
})

describe('a read the last run left out counts natively', () => {
  describe.each(Object.entries(ONLY_NATIVELY))('%s', (_, shape) => {
    it('web', async () => expect(await runsAgainOnTheWeb(shape)).toBe(false))
    it.each(TARGETS)('%s', (target) => expect(natively(shape, target).triggers).toEqual(shape.triggers ?? ['n']))
  })
})

/** Plain Mode writes state and props as names. They are the same reads once its source is signals. */
const PLAIN: Record<string, readonly [source: string, triggers: readonly string[]]> = {
  'state behind if': ["if (on) log = n", ['on', 'n']],
  'state behind &&': ["if (on && n > 1) log = 1", ['on', 'n']],
  'state after an early return': ["if (!on) return; log = n", ['on', 'n']],
  'a prop': ['log = a', ['a']],
  'a renamed prop': ['words = heading', ['title']],
  'a prop with a default': ['log = step', ['step']],
  'a prop whose default is state of the file': ['log = size', ['size', 'state.total']],
  'a default that reads state': ['log = own()', ['n']],
}

describe('in Plain Mode', () => {
  const plain = (effect: string): string => `import { Button, Stack, Text } from '@pyreon/primitives'
import { effect, state } from '@pyreon/core/plain'
let total = state(1)
export function App({ a, title: heading, step = 1, size = total }: { a: number; title: string; step?: number; size?: number }) {
  let n = state(1)
  let on = state(false)
  let log = state(0)
  let words = state('')
  const own = (k: number = n): number => k
  effect(() => { ${effect} })
  return <Stack><Text>{log}{words}</Text><Button onPress={() => { n = n + 1; on = !on; total = 2 }}>go</Button></Stack>
}
`

  it.each(Object.entries(PLAIN).flatMap(([name, [source, triggers]]) => TARGETS.map((target) => [name, target, source, triggers] as const)))('%s: %s', (_, target, source, triggers) => {
    expect(nativelyOf({ 'App.tsx': plain(source) }, target).triggers).toEqual(triggers)
  })
})

describe('a function whose body is not known here', () => {
  it.each(TARGETS)('%s: an effect that uses its answer is a warning', (target) => {
    const { triggers, warnings } = natively({ props: 'props: { get: () => number }', effect: 'log.set(props.get())' }, target)

    expect(triggers).toEqual([])
    expect(warnings).toEqual([expect.stringMatching(/^Component App: effect\(\) uses the answer of `props\.get\(\)`, a function whose body is not known here, so on (?:iOS|Android) the effect does NOT re-run/)])
  })

  it.each(TARGETS)('%s: so is the function that another one answered', (target) => {
    const { triggers, warnings } = natively({ before: 'const make = () => () => n()', effect: 'log.set(make()())' }, target)

    expect(triggers).toEqual([])
    expect(warnings).toEqual([expect.stringContaining('uses the answer of `make(…)()`')])
  })

  it.each(TARGETS)('%s: one it only calls is not, and what it is given counts', (target) => {
    const shape = { props: 'props: { onDone: (value: number) => void }', before: 'const m = signal(0)', effect: 'props.onDone(m())' }
    const renamed = { ...shape, before: 'const m = signal(0); const done = props.onDone', effect: 'done(m())' }

    expect(natively(shape, target)).toEqual({ triggers: ['m'], warnings: [] })
    expect(natively(renamed, target)).toEqual({ triggers: ['m'], warnings: [] })
  })
})

// A dev server compiles what is on the way to `const rows = props.items.filter(…)` too.
describe('a constant that is asked for itself', () => {
  it.each(TARGETS)('%s: compiles', (target) => {
    expect(natively({ before: 'const rows = rows.items', effect: 'log.set(n() + rows.length)' }, target).triggers).toEqual(['n'])
  })
})

describe('an effect that writes the signal of the file that it reads', () => {
  it.each(TARGETS)('%s: settles in one step', (target) => {
    const { code, warnings } = transform(sourceOf({ top: 'const n = signal(1)', effect: 'if (n() < 3) n.set(n() + 1)' }), { target })

    expect(warnings).toEqual([])
    expect(code).toContain('Settle()')
  })
})

describe('an effect that sends an event to the machine it asks', () => {
  it.each(TARGETS)('%s: settles in one step', (target) => {
    const { code, warnings } = transform(sourceOf({ top: DOOR, effect: "if (door() === 'closed') door.send('PRESS')" }), { target })

    expect(warnings).toEqual([])
    expect(code).toContain('Settle()')
  })
})

describe('a machine that the component hides from its effect', () => {
  const hides = (top: string): Shape => ({ top: `${top}\nfunction isOpen(): boolean { return door.matches('open') }`, before: 'const door = signal(0)', effect: 'if (isOpen()) log.set(door())' })

  it.each(TARGETS)('%s: has a name of its own, which the effect follows', (target) => {
    expect(natively(hides(DOOR), target)).toEqual({ triggers: [expect.stringMatching(/^pyreonShared_\w+\.state$/), 'door'], warnings: [] })
  })

  it.each(TARGETS)('%s: is named where other files read it under the same name', (target) => {
    expect(() => natively(hides(`export ${DOOR}`), target)).toThrow(/Component App: effect\(\) calls a function that reads `door` of its file, and the component calls something else `door`/)
  })
})

describe('a function that calls itself with a new callback at many places', () => {
  /** How often its body is gone through, and what the effect reads. */
  function walks(places: number): { readonly count: number; readonly reads: string } {
    const calls = Array.from({ length: places }, (_, i) => `visit(k - 1, () => { cb(); other.set(${i}) })`).join('; ')
    const source = sourceOf({ before: `const visit = (k: number, cb: () => void) => { if (k > 0) { ${calls} } else { cb() } }`, effect: 'visit(3, () => { log.set(n()) })' })
    const [app] = parsePyreon(source).components
    const visit = app!.decls.find((d) => d.kind === 'function' && d.name === 'visit')
    const run = app!.decls.find((d) => d.kind === 'effect')
    if (visit?.kind !== 'function' || run?.kind !== 'effect') throw new Error('The component has other declarations.')
    const [first] = visit.body
    let count = 0
    Object.defineProperty(visit.body, 0, { get: () => { count++; return first } })

    return { reads: JSON.stringify(effectUse(app!, run.fn, NO_FILE).reads), count }
  }

  // One more place adds the same few walks, however deep the calls go.
  it.each([2, 4, 8, 16])('is gone through a few times for each: %i', (places) => {
    const { count, reads } = walks(places)

    expect(reads).toContain('"name":"n"')
    expect(count).toBeLessThanOrEqual(3 * places)
  })
})
