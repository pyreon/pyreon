/**
 * A getter or setter of a store runs with the store as `this`, as its methods do: what
 * it reads is followed, what it writes reaches the readers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createStore, effect, isStore, markRaw, reconcile, shallowReactive, signal, snapshot } from '../index'

/** What `read` gives in an effect, first and after each step. */
function follow<T>(read: () => T, ...steps: Array<() => void>): T[] {
  const seen: T[] = []
  const running = effect(() => {
    seen.push(read())
  })
  for (const step of steps) step()
  running.dispose()

  return seen
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

describe('a getter in the object', () => {
  it('follows what it reads', () => {
    const store = createStore({ n: 1, get double() { return this.n * 2 } })
    expect(follow(() => store.double, () => { store.n = 5 }, () => { store.n = 5 })).toEqual([2, 10])
  })

  it('gives the value of now where nobody follows', () => {
    const store = createStore({ n: 1, get double() { return this.n * 2 } })
    expect(store.double).toBe(2)
    store.n = 5
    expect(store.double).toBe(10)
  })

  it('reads another getter, below the root, in an effect and in a computed', () => {
    const store = createStore({ cart: { n: 1, get next(): number { return this.n + 1 }, get tens(): number { return this.next * 10 } } })
    const doubled = computed(() => store.cart.tens * 2)
    expect(follow(() => [store.cart.tens, doubled()], () => { store.cart.n = 2 })).toEqual([[20, 40], [30, 60]])
  })

  it('gives a part of the store as the store of it, and a list it makes', () => {
    const store = createStore({
      items: [{ on: true }, { on: false }],
      get first() { return this.items[0]! },
      get active() { return this.items.filter((item) => item.on) },
    })
    expect(store.first).toBe(store.items[0])
    expect(follow(() => store.active.length, () => { store.items[1]!.on = true })).toEqual([1, 2])
  })

  it('works in shallowReactive, for a child of the store, and beside a signal', () => {
    const shallow = shallowReactive({ n: 1, part: {}, get double() { return this.n * 2 }, get same() { return this.part } })
    expect(follow(() => shallow.double, () => { shallow.n = 5 })).toEqual([2, 10])
    expect(isStore(shallow.same)).toBe(false)

    const store = createStore({ n: 1, get double() { return this.n * 2 } })
    const child = Object.create(store, { n: { value: 10 } }) as typeof store
    expect([child.double, store.double]).toEqual([20, 2])

    const outside = signal(1)
    const mixed = createStore({ n: 1, get sum() { return this.n + outside() } })
    expect(follow(() => mixed.sum, () => outside.set(5), () => { mixed.n = 2 })).toEqual([2, 6, 7])
  })

  it('that throws throws to its reader, who hears of the next change', () => {
    const store = createStore({ user: null as { name: string } | null, get name() { return this.user!.name } })
    const read = (): string => {
      try {
        return store.name
      } catch (error) {
        return (error as Error).constructor.name
      }
    }
    expect(follow(read, () => { store.user = { name: 'Ann' } }, () => { store.user!.name = 'Bob' })).toEqual(['TypeError', 'Ann', 'Bob'])
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('a setter in the object', () => {
  it('reaches the readers of the fields it writes, all at once', () => {
    const store = createStore({
      first: 'Ada',
      last: 'King',
      get full() { return `${this.first} ${this.last}` },
      set full(name) { [this.first, this.last] = name.split(' ') as [string, string] },
    })
    expect(follow(() => store.full, () => { store.full = 'Grace Hopper' })).toEqual(['Ada King', 'Grace Hopper'])
    expect(follow(() => store.last, () => { store.full = 'Alan Turing' })).toEqual(['Hopper', 'Turing'])
  })

  it('without a getter works as well, also when it was read before', () => {
    const store = createStore({ n: 1, set times(value: number) { this.n *= value } })
    expect(follow(() => [store.n, store.times], () => { store.times = 3 })).toEqual([[1, undefined], [3, undefined]])
  })

  it('a getter without a setter refuses a write with the error of JavaScript', () => {
    const plain = { get one() { return 1 } } as { one: number }
    const errorOf = (write: () => void): string => {
      try {
        write()
      } catch (error) {
        return String(error)
      }

      return 'no error'
    }
    expect(errorOf(() => { createStore({ get one() { return 1 } } as { one: number }).one = 2 })).toBe(errorOf(() => { plain.one = 2 }))
  })
})

class Cart {
  items = [{ price: 1 }]
  static made = 0
  note = ''
  get total(): number { return this.items.reduce((sum, item) => sum + item.price, 0) }
  get first(): { price: number } { return this.items[0]! }
  set prices(list: number[]) { this.items = list.map((price) => ({ price })) }
  add(price: number): void { this.items.push({ price }) }
}

class TaxedCart extends Cart {
  rate = 2
  override get total(): number { return super.total * this.rate }
}

class Account {
  #balance = 1
  writes = 0
  get balance(): number { return this.#balance }
  set balance(value) { this.#balance = value }

  set counted(value: number) {
    this.writes++
    this.#balance = value
  }
}

describe('the getters and setters of a class', () => {
  it('are followed, as its methods are', () => {
    const cart = createStore(new Cart())
    expect(follow(() => cart.total, () => cart.add(5), () => { cart.prices = [2, 2, 2] })).toEqual([1, 6, 6])
    expect(cart.first).toBe(cart.items[0])
    expect(cart).toBeInstanceOf(Cart)
  })

  it('`super` in a subclass reads the store too', () => {
    const cart = createStore({ cart: new TaxedCart() }).cart
    expect(follow(() => cart.total, () => cart.add(4), () => { cart.rate = 3 })).toEqual([2, 10, 15])
  })

  it('a method stays a method, and a property of its name takes its place', () => {
    const cart = createStore(new Cart())
    cart.add(1)
    cart.add(1)
    expect(cart.items).toHaveLength(3)
    const own = vi.fn()
    expect(follow(() => cart.add === own, () => { cart.add = own })).toEqual([false])
    expect(cart.add).toBe(own)
    expect(follow(() => cart.add === own, () => { cart.add = () => {} })).toEqual([true, false])
  })

  it('an object that inherits from a store follows that store', () => {
    const base = createStore({ n: 1, part: { x: 1 }, get double() { return this.n * 2 } })
    const child = createStore(Object.create(base) as typeof base)
    expect(follow(() => [child.n, child.part.x, child.double], () => { base.n = 5 }, () => { base.part.x = 7 })).toEqual([
      [1, 1, 2],
      [5, 1, 10],
      [5, 7, 10],
    ])
  })

  it('with a private field run on the instance, and say so once', () => {
    const account = createStore(new Account())
    expect(follow(() => account.balance, () => { account.balance = 5 })).toEqual([1])
    expect(account.balance).toBe(5)
    createStore(new Account()).balance = 7
    expect(warn.mock.calls.map((call: unknown[]) => String(call[0]).slice(0, 60))).toEqual([
      '[Pyreon] `get balance` runs on the class instance itself, no',
      '[Pyreon] `set balance` runs on the class instance itself, no',
    ])
    expect(warn.mock.calls[0]![0]).toContain('keep the instance out of the store with `markRaw()`')
  })

  it('a setter that wrote something before it needed the instance does not run again', () => {
    const account = createStore(new Account())
    expect(() => { account.counted = 3 }).toThrow(TypeError)
    expect(account.writes).toBe(1)
    expect(warn).not.toHaveBeenCalled()
  })

  it('of a built-in object work without a word, and markRaw keeps an instance out', () => {
    const store = createStore({ link: new URL('https://pyreon.dev/docs?q=1'), bytes: new Uint8Array([1, 2]), cart: markRaw(new Cart()) })
    store.link.hash = 'top'
    expect([store.link.pathname, store.link.href, store.bytes.length, store.bytes[1]]).toEqual(['/docs', 'https://pyreon.dev/docs?q=1#top', 2, 2])
    expect(isStore(store.cart)).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it('production runs them the same way and says nothing', () => {
    vi.stubEnv('NODE_ENV', 'production')
    class Quiet {
      #n = 1
      get n(): number { return this.#n }
    }
    expect(createStore(new Quiet()).n).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})

describe('a getter beside data', () => {
  const make = () => createStore({ n: 1, name: 'a', get double() { return this.n * 2 } })

  it('spread, keys, JSON and snapshot have its value', () => {
    const store = make()
    store.n = 4
    expect({ ...store }).toEqual({ n: 4, name: 'a', double: 8 })
    expect(Object.keys(store)).toEqual(['n', 'name', 'double'])
    expect(JSON.stringify(store)).toBe('{"n":4,"name":"a","double":8}')
    expect(snapshot(store)).toEqual({ n: 4, name: 'a', double: 8 })
  })

  it('reconcile leaves it alone: the store makes that value itself', () => {
    const store = make()
    const steps = follow(
      () => store.double,
      () => reconcile({ n: 3, name: 'b' } as typeof store, store),
      () => reconcile(JSON.parse('{"n":4,"name":"b","double":999}'), store),
    )
    expect(steps).toEqual([2, 6, 8])
    expect(store.name).toBe('b')
  })

  it('reconcile writes to a setter, and removes a key that is data', () => {
    const store = createStore({ n: 1, old: 1, get twice() { return this.n * 2 }, set twice(value) { this.n = value / 2 } })
    reconcile({ n: 1, twice: 10 } as unknown as typeof store, store)
    expect(snapshot(store)).toEqual({ n: 5, twice: 10 })
  })

  it('a key that becomes a getter, or keeps its value, keeps its readers', () => {
    const store = createStore({ n: 1, m: 1 })
    const seen = follow(
      () => store.n,
      () => { Object.defineProperty(store, 'n', { enumerable: false }) },
      () => { store.n = 2 },
      () => { Object.defineProperty(store, 'n', { get() { return this.m * 10 }, configurable: true }) },
      () => { store.m = 3 },
    )
    expect(seen).toEqual([1, 2, 10, 30])

    const same = createStore({ n: 10, m: 1 })
    const redefined = follow(
      () => same.n,
      () => { Object.defineProperty(same, 'n', { get() { return this.m * 10 }, configurable: true }) },
      () => { same.m = 3 },
    )
    expect(redefined).toEqual([10, 10, 30])
  })

  it('a definition that JavaScript refuses changes nothing for the readers', () => {
    const store = createStore(Object.seal({ n: 1 }))
    expect(follow(() => store.n, () => { expect(Reflect.defineProperty(store, 'n', { get: () => 5 })).toBe(false) }, () => { store.n = 2 })).toEqual([1, 2])
  })
})
