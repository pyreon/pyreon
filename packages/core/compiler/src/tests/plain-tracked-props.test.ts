/**
 * Total tracking over destructured props, checked by RUNNING the output of
 * both backends with the real reactivity.
 *
 * `effect` and `derived` repeat the reads a run may not reach in a prologue
 * (`try { … } catch {}`). What a read becomes depends on the binding
 * (`count()`, `props.label`, nothing for a local), so the prologue takes the
 * text of the binding. It only reads: it never throws and never calls. Only deep
 * state of the file is followed by its keys, everything else as a whole.
 *
 * The list next to a component is what it logged; an error in an effect is logged too.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { splitProps } from '@pyreon/core'
import { computed, createStore, effect, setErrorHandler, signal } from '@pyreon/reactivity'
import { transformPlain } from '../plain'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string } | null

let nativePlain: NativePlain | null = null

try {
  nativePlain =
    (createRequire(import.meta.url)(join(__dirname, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the JS pre-pass is still executed.
}

const program = (component: string): string => `'use plain'
import { state, effect, derived } from '@pyreon/core/plain'
let count = state(0)
const make = () => { log('made'); return 'm' }
${component}
C(props)
inc.run = () => { count = count + 1 }
`

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

interface World {
  props: object
  /** What the component finds in its file beside `log`, `props` and the reactivity. */
  names?: object
  /** What happens after the component ran, one after another. */
  steps: Array<(inc: () => void) => void>
}

/** `b` turns from 'one' to 'two', `count` from 0 to 1, then `a` from true to false and `user` from an object to null. */
function shapeWorld(log: (v: unknown) => void): World {
  const a = signal(true)
  const b = signal('one')
  const user = signal<{ name: string } | null>({ name: 'Ann' })

  return {
    props: {
      get a() { return a() },
      get b() { return b() },
      get user() { return user() },
      onPick: log,
    },
    steps: [
      () => b.set('two'),
      (inc) => inc(),
      () => {
        a.set(false)
        user.set(null)
      },
    ],
  }
}

/**
 * `<C user={user} uname={user.name} b={b} st={st} />`: nobody is signed in at
 * first, then Ann, nobody, Bob; `st.n` turns from 0 to 1 and `b` from 'one' to
 * 'two' while nobody is.
 */
function guardWorld(): World {
  const user = signal<{ name: string } | null>(null)
  const b = signal('one')
  const st = createStore({ n: 0 })

  return {
    props: {
      get user() { return user() },
      get uname() { return user()!.name },
      get b() { return b() },
      st,
    },
    steps: [
      () => { st.n = 1 },
      () => b.set('two'),
      () => user.set({ name: 'Ann' }),
      () => user.set(null),
      () => user.set({ name: 'Bob' }),
    ],
  }
}

/**
 * `cart` holds a store, `shop` is one that another file exports as state. At the
 * end each of them becomes another store: an effect that follows it runs again.
 * An `await tick()` does not come back any more after 20 of them, so that an
 * effect that starts itself again comes to an end.
 */
function cartWorld(log: (v: unknown) => void): World {
  const newCart = (): object => createStore({ items: [], n: 5, max: 1 })
  const cart = signal(newCart())
  const shop = signal(newCart())
  const id = signal(1)
  const open = signal(true)
  let ticks = 0

  return {
    props: {
      get cart() { return cart() },
      get id() { return id() },
      get open() { return open() },
      off: false,
      sdk: {
        get send() { return log('send') },
        get Client() { return log('Client') },
        get css() { return log('css') },
        get editor() { return log('editor') },
        get offsetHeight() { return log('offsetHeight') },
      },
    },
    names: {
      shop,
      show: () => {},
      tick: (v: unknown) => new Promise((resolve) => (++ticks > 20 ? undefined : resolve(v))),
    },
    steps: [
      () => {
        cart.set(newCart())
        shop.set(newCart())
      },
    ],
  }
}

async function run(code: string, world: (log: (v: unknown) => void) => World): Promise<unknown[]> {
  const logs: unknown[] = []
  const log = (v: unknown): void => void logs.push(v)
  setErrorHandler((error) => log(`threw: ${(error as Error).message}`))
  const { props, names: own, steps } = world(log)
  const inc: { run?: () => void } = {}
  const names = { signal, computed, effect, createStore, __plainSplitProps: splitProps, log, props, inc, ...own }
  // the JSX of an inner component only marks it as one; it is not rendered
  const js = code
    .replace(/^import .*$/gm, '')
    .replace(/return <i>.*?<\/i>/g, 'return null')
    .replace(/!(?=\.)| as any/g, '')
  new Function(...Object.keys(names), `'use strict';\n${js}`)(...Object.values(names))
  await settle()
  for (const step of steps) {
    step(inc.run!)
    await settle()
  }

  return logs
}

const SHAPES: Array<[string, string, unknown[]]> = [
  // where the read is
  ['if', `function C({ a, b }) { effect(() => { if (a) log(b) }) }`, ['one', 'two']],
  ['&&, expression body', `function C({ a, b }) { effect(() => a && log(b)) }`, ['one', 'two']],
  ['a ternary', `function C({ a, b }) { effect(() => { log(a ? b : 'off') }) }`, ['one', 'two', 'off']],
  ['??', `function C({ missing, b }) { effect(() => { log(missing ?? b) }) }`, ['one', 'two']],
  ['?.', `function C({ b, onPick }) { effect(() => { onPick?.(b) }) }`, ['one', 'two']],
  ['for', `function C({ a, b }) { effect(() => { for (const i of [1, 2]) if (a) log(b + i) }) }`, ['one1', 'one2', 'two1', 'two2']],
  ['while', `function C({ a, b }) { effect(() => { let n = 0; while (a && n < 1) { log(b); n++ } }) }`, ['one', 'two']],
  ['switch', `function C({ a, b }) { effect(() => { switch (a) { case true: log(b); break; default: log('off') } }) }`, ['one', 'two', 'off']],
  ['after an early return', `function C({ a, b }) { effect(() => { if (!a) return; log(b) }) }`, ['one', 'two']],
  ['a key of deep state, after an await', `function C({ b }) { let own = state({ n: 0 }); effect(() => { if (b === 'two') own.n = 5 }); effect(async () => { await 0; log(own.n) }) }`, [0, 5]],
  ['after an await', `function C({ b }) { effect(async () => { await 0; log(b) }) }`, ['one', 'two']],
  ['a shorthand property', `function C({ a, b }) { effect(() => { if (a) log({ b }.b) }) }`, ['one', 'two']],
  ['a handler prop', `function C({ a, b, onPick }) { effect(() => { if (a) onPick(b) }) }`, ['one', 'two']],
  ['derived', `function C({ a, b }) { const d = derived(a ? b : 'off'); effect(() => log(d)) }`, ['one', 'two', 'off']],
  ['derived with a function', `function C({ a, b }) { const d = derived(() => { if (a) return b; return 'off' }); effect(() => log(d)) }`, ['one', 'two', 'off']],
  ['beside state', `function C({ a, b }) { effect(() => { if (a) log(b + count) }) }`, ['one0', 'two0', 'two1']],
  // what the name stands for
  ['a renamed prop', `function C({ a, b: x }) { effect(() => { if (a) log(x) }) }`, ['one', 'two']],
  ['a prop of the rest', `function C({ a, ...rest }) { effect(() => { if (a) log(rest.b) }) }`, ['one', 'two']],
  ['a pattern in the body', `function C(props) { const { a, b } = props; effect(() => { if (a) log(b) }) }`, ['one', 'two']],
  ['beside a local named props', `function C({ a, b }) { effect(() => { const props = '!'; if (a) log(b + props) }) }`, ['one!', 'two!']],
  ['a component in a component', `function C({ a, b }) { const D = ({ c }) => { effect(() => { if (a) log(b + c) }); return <i>{c}</i> }; D({ c: 'c' }) }`, ['onec', 'twoc']],
  ['the whole props, read after an await: not a binding, not followed', `function C(props) { effect(async () => { await 0; log(props.b) }) }`, ['one']],
  ['the whole props, read before the await', `function C(props) { effect(async () => { const b = props.b; await 0; log(b) }) }`, ['one', 'two']],
  ['a nested prop, missing while it is not read', `function C({ a, user: { name } }) { effect(() => { if (a) log(name) }) }`, ['Ann']],
  ['a written prop: the pattern stays, read once', `function C({ a, b }) { b = 'w'; effect(() => { if (a) log(b) }) }`, ['w']],
  // defaults
  ['a literal default', `function C({ a, z = 'd' }) { effect(() => { if (a) log(z) }) }`, ['d']],
  ['a default that reads state', `function C({ a, z = count }) { effect(() => { if (a) log(z) }) }`, [0, 1]],
  ['a default that reads state, after an await', `function C({ z = count }) { effect(async () => { await 0; log(z) }) }`, [0, 1]],
  ['a default that reads a prop', `function C({ a, b, z = b }) { effect(() => { if (a) log(z) }) }`, ['one', 'two']],
  ['a default with a call runs once, reached or not', `function C({ a, b, z = make() }) { effect(() => { if (a) log(b + z) }); effect(() => { if (a) log(z) }) }`, ['made', 'onem', 'm', 'twom']],
  ['a default that computes from state', `function C({ a, z = [count].map((n) => n + 1)[0] }) { effect(() => { if (a) log(z) }) }`, [1, 2]],
  // not a read of the prop, or not one of this run
  ['a local of the same name', `function C({ a, b }) { effect(() => { const b = 'local'; if (a) log(b) }) }`, ['local']],
  ['a local in the branch, the prop after it', `function C({ a, b }) { effect(() => { if (a) { const b = 'local'; log(b) } if (a) log(b) }) }`, ['local', 'one', 'local', 'two']],
  ['only in a function that is not called', `function C({ a, b }) { effect(() => { const f = () => b; log(a) }) }`, [true, false]],
]

const threw: unknown = expect.stringMatching(/^threw: /)

/** Reads that fail while their condition does not hold. */
const GUARDS: Array<[string, string, unknown[]]> = [
  ['if / else', `function C({ user, uname }) { effect(() => { if (user) log(uname); else log('out') }) }`, ['out', 'Ann', 'out', 'Bob']],
  ['derived', `function C({ user, uname }) { const d = derived(user ? uname : 'out'); effect(() => log(d)) }`, ['out', 'Ann', 'out', 'Bob']],
  ['derived with a function', `function C({ user, uname }) { const d = derived(() => { if (!user) return 'out'; return uname }); effect(() => log(d)) }`, ['out', 'Ann', 'out', 'Bob']],
  ['a member of a prop', `function C({ user }) { effect(() => { if (user) log(user.name); else log('out') }) }`, ['out', 'Ann', 'out', 'Bob']],
  ['a nested prop', `function C({ user, user: { name } }) { effect(() => { if (user) log(name); else log('out') }) }`, ['out', 'Ann', 'out', 'Bob']],
  ['a default', `function C({ user, z = user.name }) { effect(() => { if (user) log(z); else log('out') }) }`, ['out', 'Ann', 'out', 'Bob']],
  ['a default, in derived', `function C({ user, z = user.name }) { const d = derived(user ? z : 'out'); effect(() => log(d)) }`, ['out', 'Ann', 'out', 'Bob']],
  ['after an await', `function C({ user, uname }) { effect(async () => { await 0; log(user ? uname : 'out') }) }`, ['out', 'Ann', 'out', 'Bob']],
  ['the read after one that fails is followed', `function C({ uname, b }) { let on = false; effect(() => { log('run'); if (on) log([uname, b]) }) }`, ['run', 'run', 'run', 'run', 'run']],
  ['no condition: the body fails, and only it', `function C({ uname }) { effect(() => { log(uname) }) }`, [threw, 'Ann', threw, 'Bob']],
  ['a condition that holds too early: the body fails', `function C({ b, uname }) { effect(() => { if (b) log(uname) }) }`, [threw, threw, 'Ann', threw, 'Bob']],
  ['a condition that holds too early, in derived (it keeps its last value)', `function C({ b, uname }) { const d = derived(b ? uname : ''); effect(() => log(d)) }`, [threw, undefined, threw, 'Ann', threw, 'Bob']],
  ['a key of a prop, after an await: the prop is followed, not the key', `function C({ st }) { effect(async () => { await 0; log(st.n) }) }`, [0]],
  ['a key of a prop, read before the await', `function C({ st }) { effect(async () => { const n = st.n; await 0; log(n) }) }`, [0, 1]],
  ['a key of a prop, under a condition that changes', `function C({ user, st }) { effect(() => { if (user) log(st.n) }) }`, [1, 1]],
  ['a key of a prop that the pattern names, after an await', `function C({ st: { n } }) { effect(async () => { await 0; log(n) }) }`, [0, 1]],
]

/** What a prologue takes from a default: the reads it does itself. Only the call of the component runs its code. */
const DEFAULTS: Array<[string, string, string | undefined]> = [
  ['a call', 'make()', 'props.z'],
  ['a call beside a read', 'make() + count', 'props.z, count()'],
  ['the argument of a call', 'make(count)', 'props.z, count()'],
  ['new', 'new Array(count)', 'props.z, count()'],
  ['a tagged template', 'make`${count}`', 'props.z, count()'],
  ['a method of what it reads', 'b.at(0)', 'props.z, props.b'],
  ['two branches', 'a ? count : b', 'props.z, props.a, count(), props.b'],
  ['a function', '() => count', 'props.z'],
  ['a getter', '({ get n() { return count } }).n', 'props.z'],
  ['JSX', '<i>{count}</i>', 'props.z'],
  ['another prop with a default', 'y', 'props.z, props.y, count()'],
  ['another prop with an array as its default', 'w', 'props.z, props.w, count()'],
]

/**
 * Effects that write what they mention: one run at the start, and one for the
 * new store. (With `cart.items` in the prologue each of them started itself again.)
 */
const WRITES: Array<[string, string]> = [
  ['writes in one branch, reads in the other', `function C({ open, cart }) { effect(() => { log('run'); if (open) cart.items = []; else show(cart.items.length) }) }`],
  ['writes and reads under two conditions', `function C({ open, off, cart }) { effect(() => { log('run'); if (open) cart.items = []; if (off) show(cart.items.length) }) }`],
  ['writes, then returns, reads below', `function C({ open, cart }) { effect(() => { log('run'); if (open) { cart.items = []; return } show(cart.items.length) }) }`],
  ['a ternary', `function C({ open, cart }) { effect(() => { log('run'); open ? (cart.items = []) : show(cart.items) }) }`],
  ['appends after an await', `function C({ id, cart }) { effect(async () => { log('run'); const page = await tick(id); cart.items = [...cart.items, page] }) }`],
  ['counts after an await', `function C({ cart }) { effect(async () => { log('run'); await tick(); cart.n = cart.n + 1 }) }`],
  ['turns a flag after an await', `function C({ cart }) { effect(async () => { log('run'); await tick(); if (cart.on) cart.on = false; else cart.on = true }) }`],
  ['pushes after an await, then reads the length', `function C({ cart }) { effect(async () => { log('run'); await tick(); cart.items.push(1); show(cart.items.length) }) }`],
  ['a loop with an await below the write', `function C({ cart }) { effect(async () => { log('run'); for (const i of [1, 2]) { if (i === 2) cart.n = cart.n + 1; await tick() } }) }`],
  ['a loop with an await in its head', `function C({ open, cart }) { effect(async () => { log('run'); for (let i = 0; i < (await tick(2)); i++) if (open) cart.n = cart.n + 1 }) }`],
  ['for await', `function C({ cart }) { effect(async () => { log('run'); for await (const x of [tick(1), tick(2)]) cart.items = [...cart.items, x] }) }`],
  ['an await in the write itself', `function C({ cart }) { effect(async () => { log('run'); cart.n = (await tick(1)) + cart.n }) }`],
  ['state of another file: writes in one branch, reads in the other', `function C({ open }) { effect(() => { log('run'); if (open) shop.items = []; else show(shop.items.length) }) }`],
  ['state of another file: appends after an await', `function C({ id }) { effect(async () => { log('run'); const page = await tick(id); shop.items = [...shop.items, page] }) }`],
  // Deep state of the file, spelled with `?.`, `!` or `as`: followed as a whole.
  ...(
    [
      ['own?.items', 'open ? (own.items = []) : show(own?.items)'],
      ['own?.items?.length', 'open ? (own.items = []) : show(own?.items?.length)'],
      ['own!.items', 'open ? (own.items = []) : show(own!.items)'],
      ['(own as any).items', 'open ? (own.items = []) : show((own as any).items)'],
      ['own!.n, after an await', 'await tick(); own.n = own!.n + 1'],
      ['own?.n, after an await', 'await tick(); own.n = own?.n + 1'],
      ['(own as any).n, after an await', 'await tick(); own.n = (own as any).n + 1'],
      ['own?.items ?? [], after an await', 'await tick(); own.items = [...(own?.items ?? []), 1]'],
    ] as const
  ).map(([label, body]): [string, string] => [
    label,
    `function C({ open, cart }) { let own = state({ n: 0, items: [] }); effect(async () => { log('run'); show(cart); ${body} }) }`,
  ]),
  ['a derived that holds a store: appends after an await', `function C({ id, cart }) { const d = derived(cart); effect(async () => { log('run'); const page = await tick(id); d.items = [...d.items, page] }) }`],
]

/** Nothing on the way to what a prop holds is touched before the body gets there. */
const UNTOUCHED = ['sdk.send(1)', 'new sdk.Client()', 'sdk.css`a`', 'sdk.editor.mount()', 'show(sdk.offsetHeight)']

describe('Plain Mode — effect and derived follow a destructured prop', () => {
  for (const [label, component, expected] of SHAPES) {
    it(label, async () => {
      const js = transformPlain(program(component), 'c.jsx')
      if (!js) throw new Error('[test] not a Plain Mode module')
      expect(await run(js.code, shapeWorld)).toEqual(expected)
      if (nativePlain) expect(nativePlain(program(component), 'c.jsx', null)?.code).toBe(js.code)
    })
  }
})

describe('Plain Mode — the tracking prologue only reads', () => {
  for (const [label, component, expected] of GUARDS) {
    it(`never throws: ${label}`, async () => {
      const js = transformPlain(program(component), 'c.jsx')!
      expect(await run(js.code, guardWorld)).toEqual(expected)
      if (nativePlain) expect(nativePlain(program(component), 'c.jsx', null)?.code).toBe(js.code)
    })
  }

  for (const [label, text, expected] of DEFAULTS) {
    it(`never calls: a default with ${label}`, async () => {
      const component = `function C({ a, b, y = count, w = [count], z = ${text} }) { let on = false; effect(() => { if (on) log(z) }) }`
      const js = transformPlain(program(component), 'c.jsx')!
      const effectLine = /effect\(\(\) => \{(.*?) if \(on\)/.exec(js.code)?.[1] ?? ''
      expect([...effectLine.matchAll(/try \{ (.*?) \} catch \{\}/g)].map((m) => m[1]).join(', ')).toBe(expected)
      expect(await run(js.code.replace(/<i>.*?<\/i>/g, 'null'), shapeWorld)).toEqual(text.includes('make') ? ['made'] : [])
      if (nativePlain) expect(nativePlain(program(component), 'c.jsx', null)?.code).toBe(js.code)
    })
  }

  for (const [label, component] of WRITES) {
    it(`never starts the effect again by what it writes: ${label}`, async () => {
      const js = transformPlain(program(component), 'c.tsx', { knownSignals: ['shop'] })!
      expect(await run(js.code, cartWorld)).toEqual(['run', 'run'])
      if (nativePlain) expect(nativePlain(program(component), 'c.tsx', ['shop'])?.code).toBe(js.code)
    })
  }

  for (const text of UNTOUCHED) {
    it(`never goes into a prop: ${text}`, async () => {
      const component = `function C({ off, sdk }) { effect(() => { if (off) ${text} }) }`
      const js = transformPlain(program(component), 'c.jsx')!
      expect(js.code).toContain('effect(() => { try { props.sdk } catch {} if (props.off)')
      expect(await run(js.code, cartWorld)).toEqual([])
      if (nativePlain) expect(nativePlain(program(component), 'c.jsx', null)?.code).toBe(js.code)
    })
  }

  it('leaves out what JSX in the body reads: the element follows it', () => {
    const js = transformPlain(program(`function C({ a, b }) { effect(() => { if (a) make(<i title={b}>{count}</i>) }) }`), 'c.jsx')!
    expect(js.code).toContain('effect(() => { if (props.a) make(<i title={props.b}>{count()}</i>) })')
  })
})
