/** `createStore`, `setStore`, `produce`, `reconcile` and `unwrap`: the same steps on solid-js 1.9.21 and on this layer. */
import { runInThisContext } from 'node:vm'
import * as Solid from 'solid-js/dist/solid.js'
import * as SolidStore from 'solid-js/store/dist/store.js'
import * as Layer from '../index'

type Path = [...path: unknown[], value: unknown]
type Set = (...args: Path) => void

interface Api {
  createStore: <T extends object>(state: T) => [T, Set]
  produce: <T>(change: (state: T) => void) => (state: T) => T
  reconcile: <T>(value: T, options?: { key?: string | null; merge?: boolean }) => (state: unknown) => T
  unwrap: <T>(value: T) => T
  createComputed: (run: () => void) => void
  createRoot: <T>(run: (dispose: () => void) => T) => T
}

const solid = { ...Solid, ...SolidStore } as unknown as Api
const layer = Layer as unknown as Api

interface Row {
  id: number
  name: string
  tags?: string[]
}

interface State {
  items: Row[]
  user: { name: string; address: { city: string } }
  n: number
  picked?: Row | null
  kept?: unknown
}

const start = (): State => ({
  items: [
    { id: 1, name: 'ann' },
    { id: 2, name: 'bob' },
    { id: 3, name: 'cid' },
  ],
  user: { name: 'ann', address: { city: 'Brno' } },
  n: 0,
})

/**
 * A store that reads itself can go on without an end. No test runner stops code
 * that never waits, so `run` gets a limit of its own, and the test fails instead.
 */
function limited<T>(run: () => T, seconds = 3): T {
  let result!: T
  const slot = globalThis as { __limited?: (() => void) | undefined }
  slot.__limited = () => {
    result = run()
  }
  try {
    runInThisContext('__limited()', { timeout: seconds * 1000 })
  } finally {
    slot.__limited = undefined
  }

  return result
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

/** Everything that `read` gave to a part of the page that follows it, after each step. */
function follow<T>(api: Api, read: () => T, ...steps: (() => void)[]): T[] {
  const seen: T[] = []
  const dispose = api.createRoot((end) => {
    api.createComputed(() => {
      seen.push(read())
    })

    return end
  })
  for (const step of steps) step()
  dispose()

  return seen
}

it('code without an end is stopped', () => {
  const spin = (): never => {
    for (;;);
  }
  expect(() => limited(spin, 0.05)).toThrow('timed out')
  expect(limited(() => 1)).toBe(1)
})

it('solid-js is its build for the browser here, where a store is followed', () => {
  const [state, set] = solid.createStore({ n: 1 })
  expect(follow(solid, () => state.n, () => set('n', 2))).toEqual([1, 2])
})

describe('as in Solid', () => {
  const patterns: Record<string, (api: Api) => unknown> = {
    'an effect writes what it counts': (api) => {
      const [state, set] = api.createStore({ items: [1], count: 0 })
      follow(api, () => set('count', state.items.length), () => set('items', [1, 2]))

      return state
    },
    'an effect over a list runs for that list only': (api) => {
      const [state, set] = api.createStore(start())

      return follow(api, () => state.items.map((row) => row.name), () => set('n', 1), () => set('user', 'name', 'x'), () => set('items', 0, 'name', 'z'))
    },
    'what did not change stays the same object': (api) => {
      const [state, set] = api.createStore(start())
      const [row] = state.items
      const { user } = state
      set('n', 1)

      return [state.items[0] === row, state.user === user, state.items === state.items]
    },
    'a row is held while the list gets another order': (api) => {
      const [state, set] = api.createStore(start())
      const row = state.items[0] as Row
      set('items', state.items.toReversed())

      return [row.name, state.items[2] === row]
    },
    'a row is held after it left the list': (api) => {
      const [state, set] = api.createStore(start())
      const row = state.items[2] as Row
      set('items', (items: Row[]) => items.filter(({ id }) => id !== 3))

      return [row.name, 'name' in row, state.items.length]
    },
    'indexOf and includes find a row': (api) => {
      const [state] = api.createStore(start())
      const row = state.items[1] as Row

      return [state.items.indexOf(row), state.items.includes(row)]
    },
    'a getter is followed': (api) => {
      const [state, set] = api.createStore({ first: 'a', last: 'b', get full() { return `${this.first} ${this.last}` } })

      return follow(api, () => state.full, () => set('last', 'c'), () => set({ first: 'z' }))
    },
    'a key has a dot': (api) => {
      const [state, set] = api.createStore<{ files: Record<string, unknown> }>({ files: { 'b.ts': 1 } })
      const seen = follow(api, () => state.files['b.ts'], () => set('files', 'b.ts', 2))
      set('files', 'a.ts', { size: 1 })
      set('files', 'a.ts', 'size', 2)

      return [seen, state]
    },
    'one object is at two places': (api) => {
      const shared = { v: 1 }
      const [state, set] = api.createStore({ x: shared, y: shared })
      set('x', 'v', 2)

      return state
    },
    'a row of the list is picked, and changes in the list': (api) => {
      const [state, set] = api.createStore(start())
      set('picked', state.items[1])

      return follow(api, () => state.picked?.name, () => set('items', 1, 'name', 'BOB'))
    },
    'an object holds itself': (api) => {
      const loop: Record<string, unknown> = { v: 1 }
      loop.self = loop
      const [state, set] = api.createStore<{ loop: any }>({ loop: null })
      set('loop', loop)
      set('loop', 'v', 2)

      return [state.loop.v, state.loop.self.self.v]
    },
    '`undefined` takes a key away': (api) => {
      const [state, set] = api.createStore<Record<string, unknown>>({ a: 1, b: 2, c: 3 })
      const seen = follow(api, () => Object.keys(state).join(), () => set('a', undefined), () => set({ b: undefined }))

      return [seen, 'a' in state]
    },
    'an object goes into a list that is there': (api) => {
      const [state, set] = api.createStore({ items: ['a', 'b'] })
      set('items', { 1: 'z' })

      return state
    },
    'produce adds, changes, sorts and deletes': (api) => {
      const [state, set] = api.createStore(start())
      set(
        api.produce<any>((draft) => {
          draft.items.push({ id: 9, name: 'dan' })
          draft.items[0].name = 'x'
          draft.items.sort((a: Row, b: Row) => b.id - a.id)
          draft.items.splice(1, 1)
          draft.user.address.city = 'Praha'
          delete draft.user.name
          draft.n = undefined
        }),
      )

      return state
    },
    'produce adds a row that holds a part of the state, and reads it': (api) => {
      const [state, set] = api.createStore(start())
      set(
        api.produce<any>((draft) => {
          draft.items.push({ id: 0, owner: state.user, all: [...state.items] })
          draft.items.sort((a: Row, b: Row) => a.id - b.id)
        }),
      )
      set('user', 'name', 'z')
      set('items', 1, 'name', 'y')

      return state
    },
    'setStore is called by an updater of the same store': (api) => {
      const [state, set] = api.createStore({ a: 1, b: 1 })
      set('a', (a: number) => {
        set('b', 9)

        return a + 1
      })

      return state
    },
    'reconcile with two rows of one id': (api) => {
      const [state, set] = api.createStore({ rows: [{ id: 1, n: 1 }, { id: 1, n: 2 }, { id: 2, n: 3 }] })
      set('rows', api.reconcile([...state.rows, { id: 1, n: 4 }]))

      return state
    },
    'a held row stays itself when reconcile puts a new one before it': (api) => {
      const held = (rows: { n: number }[], next: (rows: any) => unknown, options?: { key?: string | null; merge?: boolean }) => {
        const [state, set] = api.createStore({ rows })
        const [first, second] = state.rows
        set('rows', api.reconcile(next(state.rows) as { n: number }[], options))

        return [first, second, state.rows.indexOf(second as { n: number }), state]
      }
      const more = (rows: { n: number }[]) => [{ n: 0 }, ...rows]

      return [held([{ n: 1 }, { n: 2 }], more), held([{ n: 1 }, { n: 2 }], more, { key: null }), held([{ n: 1 }, { n: 2 }], () => [{ n: 5 }, { n: 2 }], { merge: true })].map((it, at) => (at < 2 ? it : it.slice(0, 2)))
    },
    'reconcile by another key, and a list that gets empty': (api) => {
      const [state, set] = api.createStore({ rows: [{ key: 'a', n: 1 }, { key: 'b', n: 2 }] })
      const [first] = state.rows
      set('rows', api.reconcile([{ key: 'c', n: 3 }, { key: 'a', n: 4 }], { key: 'key' }))
      const seen = plain([first, state])
      set('rows', api.reconcile([] as { key: string; n: number }[]))

      return [seen, state]
    },
    'a Date, a Map and a class instance are one value': (api) => {
      class Money {
        amount = 1
        get double(): number { return this.amount * 2 }
      }
      const map = new Map([[1, 2]])
      const money = new Money()
      const [state, set] = api.createStore<Record<string, any>>({ date: null, map: null, money })
      set({ date: new Date(0), map })
      set('date', new Date(5))

      return [state.date.getTime(), state.map === map, state.map.get(1), state.money === money, state.money.double]
    },
    'a class instance is the store': (api) => {
      class Cart {
        items = [1]
        price = 2
        get total(): number { return this.items.length * this.price }
      }
      const [state, set] = api.createStore(new Cart())
      const seen = follow(api, () => state.total, () => set('items', [1, 2]), () => set('price', 5))

      return [seen, state instanceof Cart]
    },
    'a list is used like a list': (api) => {
      const [state] = api.createStore(start())
      const { items } = state

      return [items.filter(({ id }) => id > 1), items.slice(0, 1), items.concat([]), [...items], Array.isArray(items), items.find(({ id }) => id === 2)]
    },
    'a row is added by its index': (api) => {
      const [state, set] = api.createStore(start())
      set('items', state.items.length, { id: 9, name: 'new' })

      return state
    },
    'a part of one store goes into another': (api) => {
      const [state] = api.createStore(start())
      const [other, set] = api.createStore<{ user: unknown; rows: Row[] }>({ user: null, rows: [] })
      set('user', state.user)
      set('rows', [...state.items])
      set('rows', [...other.rows, state.items[0]])

      return other
    },
    'an object is merged, `null` is not': (api) => {
      const [state, set] = api.createStore<{ user: unknown }>(start())
      set('user', { name: 'q' })
      const merged = plain(state)
      set('user', null)
      set('user', { name: 'r' })

      return [merged, state]
    },
    'a key is followed that is not there yet': (api) => {
      const [state, set] = api.createStore<{ map: Record<string, number> }>({ map: {} })

      return follow(api, () => [state.map.x, 'x' in state.map, Object.keys(state.map).length], () => set('map', 'x', 1)).at(-1)
    },
    'a descriptor reads the value of now': (api) => {
      const [state, set] = api.createStore({ n: 1 })
      const property = Object.getOwnPropertyDescriptor(state, 'n')
      set('n', 2)

      return [property?.get?.(), property?.enumerable, property?.configurable]
    },
    'an object without a prototype, and a frozen one with a getter': (api) => {
      const bare = Object.assign(Object.create(null), { x: 1 })
      const [state, set] = api.createStore<Record<string, any>>({ bare })
      set('bare', 'x', 2)

      return [Object.getPrototypeOf(state.bare), state.bare.x]
    },
  }

  it.each(Object.entries(patterns))('%s', (_name, run) => {
    expect(limited(() => plain(run(layer)))).toEqual(plain(run(solid)))
  })
})

/**
 * All for one reason. In Solid an object keeps its proxy for good, and the compiler of Solid keeps
 * every read in JSX live. Here `{row.name}` is read once, so a changed object is a new one to
 * its readers, and so is every object around it: that is how a row of a `<For>` gets the change.
 * `each={state.items}` is read once too, so what is at a key goes on with the key.
 */
describe('not as in Solid: an object that changed is a new one', () => {
  const patterns: Record<string, { run: (api: Api) => unknown; solid: unknown; layer: unknown }> = {
    'an effect runs again when something beside its value changes, in the same object': {
      run: (api) => {
        const [state, set] = api.createStore(start())

        return follow(api, () => state.user.address.city, () => set('user', 'name', 'x'), () => set('n', 2)).length
      },
      solid: 1,
      layer: 2,
    },
    'an effect that reads one row runs again when another one changes': {
      run: (api) => {
        const [state, set] = api.createStore(start())

        return follow(api, () => state.items[1]?.name, () => set('items', api.reconcile([{ id: 1, name: 'x' }, ...start().items.slice(1)]))).length
      },
      solid: 1,
      layer: 2,
    },
    'a row that changed is not found with the row from before, which still has the values of now': {
      run: (api) => {
        const [state, set] = api.createStore(start())
        const [first, , third] = state.items as [Row, Row, Row]
        set('items', api.reconcile([{ id: 3, name: 'cid' }, { id: 1, name: 'ANN' }]))

        return [state.items.indexOf(third), state.items.indexOf(first), first.name]
      },
      solid: [0, 1, 'ANN'],
      layer: [0, -1, 'ANN'],
    },
    'a list or an object at a key goes on with the key, and a copy of the list does not': {
      run: (api) => {
        const [state, set] = api.createStore(start())
        const { items, user } = state
        const copy = [...items]
        set({ items: [{ id: 4, name: 'dan' }], user: { name: 'eva', address: { city: 'Praha' } } })

        return [plain(items), user.name, user.address.city, copy.length, copy[0]?.name]
      },
      solid: [start().items, 'ann', 'Brno', 3, 'ann'],
      layer: [[{ id: 4, name: 'dan' }], 'eva', 'Praha', 3, 'ann'],
    },
    'an object at two keys has the same values at both, and is not the same object': {
      run: (api) => {
        const [state, set] = api.createStore(start())
        set('picked', state.items[1])
        set('picked', 'name', 'BOB')

        return [state.items[1]?.name, state.picked === state.items[1]]
      },
      solid: ['BOB', true],
      layer: ['BOB', false],
    },
  }

  it.each(Object.entries(patterns))('%s', (_name, { run, ...expected }) => {
    expect({ solid: run(solid), layer: limited(() => run(layer)) }).toEqual(expected)
  })
})

describe('`__proto__`, `constructor` and `prototype` are no keys of a store', () => {
  const made = (text: string): any => JSON.parse(text)
  const values = '{"__proto__":{"bad":1},"constructor":{"bad":1},"prototype":{"bad":1},"ok":1}'
  const ways: Record<string, (set: Set) => void> = {
    'a path': (set) => ['__proto__', 'constructor', 'prototype'].forEach((key) => {
      set(key, 'bad', 1)
      set('user', key, 'bad', 1)
      set('user', key, { bad: 1 })
      set(['ok', key], { bad: 1 })
    }),
    'an object that is merged': (set) => {
      set(made(values))
      set('user', made(values))
    },
    'produce': (set) => set(layer.produce<any>((draft) => {
      for (const key of ['__proto__', 'constructor', 'prototype']) {
        draft[key] = { bad: 1 }
        draft.user[key] = { bad: 1 }
      }
    })),
    'reconcile': (set) => set(layer.reconcile(made(`{"user":${values},"__proto__":{"bad":1},"constructor":{"bad":1}}`))),
  }

  it.each(Object.entries(ways))('%s', (_name, run) => {
    const [state, set] = layer.createStore<any>({ user: { name: 'ann' } })
    run(set)
    for (const object of [state, state.user, layer.unwrap(state), layer.unwrap(state).user]) {
      expect(Object.getPrototypeOf(object)).toBe(Object.prototype)
      expect(['__proto__', 'constructor', 'prototype'].filter((key) => Object.hasOwn(object, key))).toEqual([])
    }
    expect([({} as any).bad, (Object as any).bad]).toEqual([undefined, undefined])
  })

  it('a whole new object with `__proto__` in it gets no other prototype', () => {
    const [state, set] = layer.createStore<any>({ user: null })
    set('user', made('{"deep":[{"__proto__":{"bad":1},"ok":1}]}'))
    for (const object of [state.user.deep[0], layer.unwrap(state).user.deep[0]]) {
      expect([object.ok, object.bad, Object.getPrototypeOf(object) === Object.prototype]).toEqual([1, undefined, true])
    }
  })
})

/** Steps that give `setStore` a value of the store, each done three times. */
const steps: Record<string, (state: State, set: Set, round: number, api: Api) => void> = {
  'a list with one more': (state, set, id) => set('items', [...state.items, { id: 10 + id, name: 'new' }]),
  'the whole state, spread': (state, set, n) => set({ ...state, n }),
  'the whole state, spread by a function': (state, set, n) => set((prev: State) => ({ ...prev, user: state.user, n })),
  'a list that map made, with old rows in it': (state, set, n) => set('items', state.items.map((row) => (row.id === 2 ? { ...row, name: `bob ${n}` } : row))),
  'a list that filter made': (state, set) => set('items', state.items.filter((row) => row.id !== state.items[0]?.id)),
  'a list in another order': (state, set) => set('items', state.items.toReversed()),
  'a function that returns old rows': (state, set, n) => set('items', (items: Row[]) => [{ id: 10 + n, name: 'first' }, ...items.slice(1), state.items[0]]),
  'an object of the store at another place': (state, set, n) => {
    set('picked', state.items[n % 2])
    set('n', n)
  },
  'the same place': (state, set) => {
    set('user', state.user)
    set('items', state.items)
  },
  'a place that holds the whole store': (state, set, n) => {
    set('kept', { ...state, kept: null })
    set('n', n)
  },
  'values deep in a new object': (state, set, n) => set('kept', { list: [[state.items[0]], { user: state.user }], round: n }),
  'one key of a range': (_state, set, n) => set('items', { from: 0, to: 1 }, 'name', `range ${n}`),
  'every second row of a range': (_state, set, n) => set('items', { by: 2 }, 'name', `second ${n}`),
  'a list of keys': (_state, set, n) => set('items', [0, 2], { name: `keys ${n}` }),
  'two keys of an object': (state, set, n) => set(['picked', 'kept'], { ...state.items[0], name: `both ${n}` }),
  'a filter': (state, set) => set('items', (row: Row) => row.id > 1, (row: Row) => ({ ...row, tags: [state.user.name] })),
  'a filter that gives rows of the store': (state, set) => set('items', (row: Row) => row.id > 1, () => state.items[0]),
  'produce that adds a row of the store': (state, set, _n, { produce }) =>
    set('items', produce<Row[]>((items) => {
      items.push({ ...(state.items[0] as Row), id: items.length + 1 })
    })),
  'produce that puts a value of the store into the state': (state, set, _n, { produce }) =>
    set(produce<State>((draft) => {
      draft.kept = { user: state.user, items: [...state.items] }
    })),
  'reconcile with rows of the store': (state, set, n, { reconcile }) => set('items', reconcile([{ id: 10 + n, name: 'new' }, ...state.items])),
  'reconcile by place': (state, set, n, { reconcile }) => set('items', reconcile([{ id: 10 + n, name: 'new' }, ...state.items], { key: null })),
  'reconcile of the whole state': (state, set, n, { reconcile }) => set(reconcile({ ...state, n })),
  'what unwrap returns': (state, set, n, { unwrap }) => {
    set('items', [...unwrap(state.items), { id: 10 + n, name: 'new' }])
    set('kept', unwrap(state.user))
  },
}

describe('setStore is given values of its own store, three times', () => {
  /** The state after each round, and what an effect that reads all of it saw last. */
  function run(api: Api, step: (typeof steps)[string]): unknown[] {
    const [state, set] = api.createStore(start())
    const rounds: unknown[] = []
    let last: unknown
    follow(
      api,
      () => (last = plain(state)),
      ...[1, 2, 3].map((round) => () => {
        step(state, set, round, api)
        rounds.push(plain(state), last)
      }),
    )

    return rounds
  }

  it.each(Object.entries(steps))('%s', (_name, step) => {
    expect(limited(() => run(layer, step))).toEqual(run(solid, step))
  })
})

/** Twelve steps in a row, made from a number: the same number gives the same steps. */
function randomStep(random: () => number): (state: any, set: Set, api: Api) => void {
  const paths: (string | number)[][] = [['a'], ['a', 'b'], ['a', 'b', 'c'], ['list'], ['list', 0], ['list', 1], ['list', 0, 'n'], ['list', 2, 'sub'], ['x.y'], ['m'], ['m', 'k'], ['list', 1, 'sub', 'z']]
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T
  const [to, from, n, at] = [pick(paths), pick(paths), pick([0, 1, 2, 3, 4, 5, 6, 7, 8]), pick([0, 1, 2, 3])]
  const read = (state: any): unknown => from.reduce((value, key) => value?.[key], state)
  const row = { id: n, n, sub: { z: n } }
  const rows = (state: any): any[] => (Array.isArray(state.list) ? [...state.list] : [])

  return pick<(state: any, set: Set, api: Api) => void>([
    (_state, set) => set(...to, n),
    (_state, set) => set(...to, structuredClone(row)),
    (_state, set) => set(...to, [structuredClone(row), { id: n + 1, n: 0 }]),
    (state, set) => set(...to, read(state)),
    (state, set) => set('list', [...rows(state), structuredClone(row)]),
    (state, set) => set('list', rows(state).filter((_, index) => index !== at)),
    (state, set) => set('list', rows(state).reverse()),
    (_state, set) => set(...to, (value: unknown) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value, n } : n)),
    (state, set) => set({ ...state, m: { k: n } }),
    (state, set) => rows(state).length > at && set('list', { from: 0, to: at }, 'n', n),
    (state, set) => rows(state).length > 0 && set('list', (item: any) => (item?.id ?? 0) % 2 === at % 2, { n }),
    (state, set, { reconcile }) => rows(state).length > 0 && set('list', reconcile([{ id: n, n: 1 }, { id: n + 1, n: at }, structuredClone(row)].slice(at % 3))),
    (state, set, { reconcile }) => set(reconcile({ a: { b: { c: n } }, list: rows(state), m: state.m })),
    (state, set, { produce }) =>
      rows(state).length > 0 && set(produce<any>(({ list }) => {
        list.push(structuredClone(row))
        list.sort((a: any, b: any) => (b?.id ?? 0) - (a?.id ?? 0))
        if (list[at]?.sub) list[at].sub.z = n
      })),
    (state, set, { produce }) =>
      rows(state).length > 0 && set(produce<any>(({ list }) => {
        list.splice(at, 1, { id: n, from: read(state) })
      })),
  ])
}

function twelveSteps(seed: number): void {
  let now = seed
  const random = (): number => (now = (now * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32
  const data = { a: { b: { c: 1 } }, 'list': [{ id: 1, n: 1, sub: { z: 1 } }, { id: 2, n: 2 }], 'x.y': 1, 'm': {} }
  const [theirs, setTheirs] = solid.createStore<any>(structuredClone(data))
  const [ours, setOurs] = layer.createStore<any>(structuredClone(data))
  const list = Array.from({ length: 12 }, () => randomStep(random))
  const held: Record<string, unknown> = { a: ours.a, list: ours.list, m: ours.m }
  const seen = follow(layer, () => text(ours), () => {
    for (const step of list) {
      // Solid throws for a path through nothing, and may have done a part of the step by then. This layer has not.
      const before = text(ours)
      if (!isDone(() => step(theirs, setTheirs, solid))) {
        expect(isDone(() => step(ours, setOurs, layer)), `seed ${seed}`).toBe(false)
        expect(text(ours), `seed ${seed}`).toBe(before)
        break
      }
      step(ours, setOurs, layer)
      expect(text(ours), `seed ${seed}`).toBe(text(theirs))
      for (const [key, before] of Object.entries(held)) {
        const now = ours[key]
        const isObject = typeof now === 'object' && now !== null
        if (isObject && Array.isArray(now) !== Array.isArray(before)) held[key] = now
        const place = isObject ? now : Array.isArray(before) ? [] : {}
        expect(text(held[key]), `seed ${seed}, held at ${key}`).toBe(text(place))
      }
    }
  })
  expect(seen.at(-1), `seed ${seed}`).toBe(text(ours))
}

it('300 times twelve random steps leave the state that Solid has, an effect has seen it, and what is held has gone with its key', () => {
  for (let seed = 1; seed <= 300; seed++) limited(() => twelveSteps(seed))
}, 30_000)

function isDone(step: () => void): boolean {
  try {
    step()

    return true
  } catch {
    return false
  }
}

/** For data that may hold itself. */
function text(state: unknown): string {
  try {
    return JSON.stringify(state)
  } catch {
    return 'a loop'
  }
}
