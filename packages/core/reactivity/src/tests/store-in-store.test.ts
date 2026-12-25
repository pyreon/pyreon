/**
 * What is a store already is not wrapped again. `{ ...store }` copies the stores
 * of what is in it, so `state = { ...state, n }` meets them with every update.
 */
import { effect } from '../effect'
import { reconcile } from '../reconcile'
import { signal } from '../signal'
import { createStore, isStore, markRaw, shallowReactive, snapshot } from '../store'

interface Item { id: number; tags: string[] }
interface State { n: number; items: Item[]; user: { name: string } }

const initial = (): State => ({ n: 0, items: [{ id: 1, tags: ['a'] }], user: { name: 'Ann' } })

/** With `===`: a failing `toBe` prints both, and layers of stores take it for ever. */
const expectSame = (a: unknown, b: unknown): void => expect(a === b).toBe(true)

/** How many proxies `run` makes. */
function countProxies(run: () => void): number {
  const Real = Proxy
  let made = 0
  vi.stubGlobal('Proxy', function (target: object, handler: ProxyHandler<object>) {
    made++

    return new Real(target, handler)
  })
  try {
    run()
  } finally {
    vi.unstubAllGlobals()
  }

  return made
}

/** Each makes the next state from the last one, as code does that never changes an object in place. */
const UPDATES: Array<[string, (s: State) => State]> = [
  ['a spread', (s) => ({ ...s, n: s.n + 1 })],
  ['Object.assign', (s) => Object.assign({}, s, { n: s.n + 1 })],
  ['a spread, with a new list', (s) => ({ ...s, n: s.n + 1, items: [...s.items] })],
  ['a list of copies', (s) => ({ ...s, n: s.n + 1, items: s.items.map((item) => ({ ...item })) })],
  ['a filtered list', (s) => ({ ...s, n: s.n + 1, items: s.items.filter(() => true) })],
  ['a changed nested object', (s) => ({ ...s, n: s.n + 1, user: { ...s.user, name: `${s.n}` } })],
]

describe('a store that holds a store', () => {
  for (const [name, update] of UPDATES) {
    test(`the 200th update costs what the second one does: ${name}`, () => {
      const state = signal(createStore(initial()))
      const readAll = (): string => `${state().n} ${state().items[0]!.tags[0]} ${state().user.name}`
      const tags = state().items[0]!.tags
      const step = (): void => {
        state.set(createStore(update(state())))
        readAll()
        // Before the next update: each layer would double the work of the one after it.
        expectSame(state().items[0]!.tags, tags)
      }
      step()
      const second = countProxies(step)
      for (let i = 0; i < 197; i++) step()
      expect(countProxies(step)).toBe(second)
      expect(state().n).toBe(200)
    })
  }

  test('createStore and shallowReactive give back a store of either kind', () => {
    const deep = createStore(initial())
    const shallow = shallowReactive(initial())
    for (const store of [deep, shallow]) {
      expectSame(createStore(store), store)
      expectSame(shallowReactive(store), store)
      expectSame(createStore({ store }).store, store)
      expectSame(createStore([store])[0], store)
      expectSame(shallowReactive({ store }).store, store)
    }
  })

  test('a shallow store in a deep one stays shallow', () => {
    const store = createStore({ box: shallowReactive({ user: { name: 'Ann' } }) })
    expect(isStore(store.box)).toBe(true)
    expect(isStore(store.box.user)).toBe(false)
  })

  test('the old and the new store share what was not replaced, and its readers', () => {
    const old = createStore(initial())
    const next = createStore({ ...old, n: 1 })
    const seen: string[] = []
    effect(() => {
      seen.push(`${next.items.length} ${next.user.name}`)
    })
    expectSame(next.items, old.items)
    old.items.push({ id: 2, tags: [] })
    next.user.name = 'Bob'
    expect(seen).toEqual(['1 Ann', '2 Ann', '2 Bob'])
    expect(old.user.name).toBe('Bob')
    // What each has of its own is not shared.
    next.n = 5
    expect(old.n).toBe(0)
  })

  test('a nested object is the same at each read, also after it was assigned to itself', () => {
    const store = createStore(initial())
    const { items } = store
    store.items = items
    expectSame(store.items, items)
    expectSame(store.items[0], items[0])
  })

  test('a store that holds itself', () => {
    const store = createStore<{ n: number; self?: unknown }>({ n: 1 })
    store.self = store
    expectSame(store.self, store)
    const copy = snapshot(store)
    expectSame(copy.self, copy)
    expect(isStore(copy)).toBe(false)
  })

  test('snapshot, JSON and structuredClone of a state that was spread many times', () => {
    let state = createStore(initial())
    for (let i = 0; i < 10; i++) state = createStore({ ...state, n: state.n + 1 })
    const plain = { ...initial(), n: 10 }
    expect(JSON.parse(JSON.stringify(state))).toEqual(plain)
    const copy = snapshot(state)
    expect(copy).toEqual(plain)
    expect(isStore(copy.items)).toBe(false)
    expect(structuredClone(copy)).toEqual(plain)
    let runs = 0
    effect(() => {
      runs++
      snapshot(state)
    })
    state.items[0]!.tags.push('b')
    expect(runs).toBe(1) // it follows nothing
  })

  test('a Map, a Set, a Date and a marked object come out as they are', () => {
    const list = createStore([1])
    const map = new Map([['list', list]])
    const values = { map, set: new Set([list]), date: new Date(0), marked: markRaw({ list }) }
    let store = createStore(values)
    for (let i = 0; i < 10; i++) store = createStore({ ...store })
    expectSame(store.map, map)
    expectSame(store.set, values.set)
    expectSame(store.date, values.date)
    expectSame(store.marked, values.marked)
    expectSame(store.map.get('list'), list)
  })

  test('an instance of a class keeps its methods and its state', () => {
    class Cart {
      items = [1]
      add(n: number): void { this.items = [...this.items, n] }
    }
    let store = createStore({ cart: new Cart() })
    const { cart } = store
    const sizes: number[] = []
    effect(() => {
      sizes.push(cart.items.length)
    })
    for (let i = 0; i < 10; i++) store = createStore({ ...store })
    store.cart.add(2)
    expectSame(store.cart, cart)
    expect(sizes).toEqual([1, 2])
  })

  test('its data is that of plain objects, whatever is copied and changed', () => {
    /** The same steps for a store and for a plain object. */
    const run = (seed: number, make: (s: State) => State): string[] => {
      let random = seed
      const next = (n: number): number => (random = (random * 48271) % 2147483647) % n
      const states = [make(initial())]
      const seen: string[] = []
      for (let i = 0; i < 12; i++) {
        const state = states[next(states.length)]!
        const item = state.items[next(state.items.length)]
        const steps: Array<() => unknown> = [
          () => states.push(make({ ...state, n: i })),
          () => states.push(make({ ...state, items: [...state.items] })),
          () => state.items.push({ id: i, tags: ['b'] }),
          () => state.items.shift(),
          () => (state.items = state.items.map((other) => ({ ...other, id: i }))),
          () => item?.tags.push(`${i}`),
          () => (state.user = { ...state.user, name: `${i}` }),
          () => (state.user.name = `${i}`),
        ]
        steps[next(steps.length)]!()
        seen.push(JSON.stringify(states))
      }

      return seen
    }
    for (let seed = 1; seed <= 400; seed++) expect(run(seed, createStore), `seed ${seed}`).toEqual(run(seed, (s) => s))
  })

  test('reconcile replaces a shallow store in a list, so its readers hear it', () => {
    const store = createStore({ list: shallowReactive([{ a: 1 }]) })
    const seen: number[] = []
    effect(() => {
      seen.push(store.list[0]!.a)
    })
    reconcile({ list: [{ a: 2 }] }, store)
    expect(seen).toEqual([1, 2])
  })

  test('reconcile replaces a Date and a Map in a list', () => {
    const store = createStore<{ list: unknown[] }>({ list: [new Date(0), new Map([['a', 1]])] })
    const seen: string[] = []
    effect(() => {
      const [date, map] = store.list as [Date, Map<string, number>]
      seen.push(`${date.getTime()} ${map.get('a')}`)
    })
    reconcile({ list: [new Date(5), new Map([['a', 2]])] }, store)
    expect(seen.at(-1)).toBe('5 2')
  })

  test('a frozen object that holds stores', () => {
    const user = createStore({ name: 'Ann' })
    const store = createStore(Object.freeze({ user }))
    expectSame(store.user, user)
    expectSame(createStore({ ...store }).user, user)
  })
})
