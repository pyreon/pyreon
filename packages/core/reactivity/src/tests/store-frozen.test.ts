/**
 * Frozen objects in a store: what is nested in one is a store and is followed, and a
 * write to the frozen object itself throws the error JavaScript throws.
 *
 * Production has an empty target under the proxy and development a filled one, so
 * everything runs in both.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore, effect, isStore, reconcile, shallowReactive, snapshot } from '../index'

function follow<T>(read: () => T, ...steps: Array<() => void>): T[] {
  const seen: T[] = []
  const running = effect(() => {
    seen.push(read())
  })
  for (const step of steps) step()
  running.dispose()

  return seen
}

function errorOf(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    return String(error)
  }

  return 'no error'
}

type Loose = Record<string, any>

describe.each(['development', 'production'])('frozen, in %s', (mode) => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', mode)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('a frozen root and a frozen part can be read to the bottom', () => {
    expect(createStore(Object.freeze({ a: { b: 1 } })).a.b).toBe(1)
    const store = createStore({ config: Object.freeze({ list: [1, { x: 2 }] as const }), rows: Object.freeze([{ x: 1 }, { x: 2 }]) })
    expect(store.config.list[1].x).toBe(2)
    expect(store.rows.map((row) => row.x)).toEqual([1, 2])
    expect(store.rows.length).toBe(2)
    expect(isStore(store.config)).toBe(true)
    expect(store.config).toBe(store.config)
  })

  it('what is nested in it is followed', () => {
    const store = createStore({ config: Object.freeze({ filter: { text: 'a' }, tags: ['x'] }) })
    expect(follow(() => store.config.filter.text + store.config.tags.length, () => { store.config.filter.text = 'b' }, () => store.config.tags.push('y'))).toEqual(['a1', 'b1', 'b2'])
  })

  it('replacing the frozen part is followed', () => {
    const store = createStore<Loose>({ user: Object.freeze({ name: 'Ann' }) })
    expect(follow(() => store.user.name, () => { store.user = Object.freeze({ name: 'Bob' }) })).toEqual(['Ann', 'Bob'])
  })

  it('keys, `in`, spread, JSON, entries, descriptors and instanceof', () => {
    const hidden = Symbol('hidden')
    class Row { cells = [{ v: 1 }] }
    const raw = Object.freeze({ a: { b: 1 }, list: Object.freeze([1, { c: 2 }]), [hidden]: 3 })
    const store = createStore({ part: raw, row: Object.freeze(new Row()) })
    expect(Object.keys(store.part)).toEqual(['a', 'list'])
    expect(Reflect.ownKeys(store.part)).toEqual(['a', 'list', hidden])
    expect(['a' in store.part, 'z' in store.part, Object.hasOwn(store.part, 'list')]).toEqual([true, false, true])
    expect({ ...store.part }).toEqual({ a: { b: 1 }, list: [1, { c: 2 }], [hidden]: 3 })
    expect(JSON.stringify(store.part)).toBe('{"a":{"b":1},"list":[1,{"c":2}]}')
    expect([...store.part.list]).toHaveLength(2)
    expect(Array.isArray(store.part.list)).toBe(true)
    expect(Object.getOwnPropertyDescriptor(store.part.list, 'length')!.value).toBe(2)
    expect(Object.getOwnPropertyDescriptor(store.part, 'a')).toMatchObject({ writable: false, enumerable: true })
    expect(Object.getOwnPropertyDescriptor(store.part, 'z')).toBeUndefined()
    expect(store.row).toBeInstanceOf(Row)
    expect(store.row.cells[0]!.v).toBe(1)
  })

  it('a write to it throws the error of JavaScript', () => {
    const plain = (): Loose => Object.freeze({ a: 1 })
    const list = (): any[] => Object.freeze([1]) as unknown as any[]
    const part = (value: object): Loose => createStore({ value }).value
    expect(errorOf(() => { part(plain()).a = 2 })).toBe(errorOf(() => { plain().a = 2 }))
    expect(errorOf(() => { part(plain()).z = 2 })).toBe(errorOf(() => { plain().z = 2 }))
    expect(errorOf(() => { delete part(plain()).a })).toBe(errorOf(() => { delete plain().a }))
    expect(errorOf(() => part(list()).push(2))).toBe(errorOf(() => list().push(2)))
    expect(errorOf(() => Object.defineProperty(part(plain()), 'z', { value: 1 }))).toMatch(/^TypeError/)
    expect(errorOf(() => { part(plain()).a = 2 })).toMatch(/^TypeError/)
  })

  it('a getter of a frozen object is followed', () => {
    const store = createStore({ part: Object.freeze({ in: { n: 1 }, get double() { return this.in.n * 2 } }) })
    expect(follow(() => store.part.double, () => { store.part.in.n = 4 })).toEqual([2, 8])
  })

  it('an object that takes no new keys can still change', () => {
    const store = createStore({ part: Object.seal({ n: 1, in: { x: 1 } }) })
    expect(follow(() => store.part.n + store.part.in.x, () => { store.part.n = 5 }, () => { store.part.in.x = 2 })).toEqual([2, 6, 7])
    expect(errorOf(() => { (store.part as Loose).z = 1 })).toMatch(/^TypeError/)
  })

  it('one property that is fixed gives its value as it is', () => {
    const meta = { k: 1 }
    const store = createStore(Object.defineProperty({ n: 1 }, 'meta', { value: meta }) as { n: number; meta: { k: number } })
    expect(store.meta).toBe(meta)
    expect(store.meta.k).toBe(1)
  })

  it('a store that is frozen after it was read can be read', () => {
    const store = createStore({ a: { b: 1 }, list: [{ c: 1 }] })
    expect(follow(() => store.a.b + store.list[0]!.c, () => { Object.freeze(store) }, () => { Object.freeze(store.list) })).toEqual([2])
    expect([store.a.b, store.list[0]!.c, Object.isFrozen(store), Object.isFrozen(store.list)]).toEqual([1, 1, true, true])
  })

  it('a part that is frozen already can be frozen again, or sealed, read or not', () => {
    const make = () => createStore({ part: Object.freeze({ a: { b: 1 }, list: Object.freeze([1, { c: 2 }] as const) }) })
    const store = make()
    expect(store.part.a.b).toBe(1)
    for (const { part } of [store, make()]) {
      expect(Object.freeze(part)).toBe(part)
      expect(Object.freeze(part.list)).toEqual([1, { c: 2 }])
      expect([Object.isFrozen(part), Object.isFrozen(part.list), part.a.b, part.list.length]).toEqual([true, true, 1, 2])
      expect(Object.keys(part)).toEqual(['a', 'list'])
      expect(JSON.stringify({ ...part })).toBe('{"a":{"b":1},"list":[1,{"c":2}]}')
    }
    const { part } = make()
    Object.seal(part.list)
    Object.preventExtensions(part)
    expect(part.list[1].c).toBe(2)
    expect([Object.isExtensible(part), errorOf(() => { (part as Loose).a = 2 }).startsWith('TypeError')]).toEqual([false, true])
  })

  it('a helper that freezes everything goes through a store', () => {
    const deepFreeze = (value: unknown): void => {
      if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return
      Object.freeze(value)
      for (const key of Reflect.ownKeys(value)) deepFreeze((value as Record<PropertyKey, unknown>)[key])
    }
    const store = createStore({ part: Object.freeze({ a: { b: 1 }, list: Object.freeze([1, { c: 2 }] as const) }) })
    deepFreeze(store.part)
    deepFreeze(store)
    expect([store.part.a.b, store.part.list[1].c, Object.isFrozen(store.part.a)]).toEqual([1, 2, true])
  })

  it('snapshot copies a frozen part into one that can change', () => {
    const copy = snapshot(createStore({ part: Object.freeze({ a: { b: 1 }, list: Object.freeze([1]) }) }))
    expect(copy).toEqual({ part: { a: { b: 1 }, list: [1] } })
    expect([Object.isFrozen(copy.part), isStore(copy.part)]).toEqual([false, false])
  })

  it('shallowReactive gives a frozen object as it is, with what is in it', () => {
    const raw = Object.freeze({ a: { b: 1 } })
    const store = shallowReactive(raw)
    expect(store.a).toBe(raw.a)
    expect([isStore(store), Object.isFrozen(store)]).toEqual([true, true])
  })

  describe('reconcile', () => {
    const answer = (n: number): Loose =>
      Object.freeze({ user: Object.freeze({ name: 'Ann', tags: Object.freeze(['a', n]) }), rows: Object.freeze([Object.freeze({ id: 1, n }), Object.freeze({ id: 2, n: 0 })]) })

    it('replaces a frozen part', () => {
      const store = createStore<Loose>({ config: Object.freeze({ a: { b: 1 }, n: 1 }) })
      expect(follow(() => store.config.n, () => reconcile({ config: { a: { b: 2 }, n: 2 } }, store))).toEqual([1, 2])
      expect(snapshot(store)).toEqual({ config: { a: { b: 2 }, n: 2 } })
    })

    it('takes one frozen answer after the other, and touches only what changed', () => {
      const store = createStore<Loose>({ rows: [] })
      reconcile(answer(1), store)
      const [first, second] = store.rows
      expect(follow(() => store.rows[0].n, () => reconcile(answer(2), store), () => reconcile(answer(3), store))).toEqual([1, 2, 3])
      expect(follow(() => store.rows[1].n, () => reconcile(answer(4), store))).toEqual([0])
      expect([store.rows[0] === first, store.rows[1] === second]).toEqual([true, true])
      expect(snapshot(store)).toEqual(answer(4))
    })

    it('keeps a frozen instance, and a row that is in the answer twice', () => {
      class Money { amount = 1 }
      const price = Object.freeze(new Money())
      const row = Object.freeze({ id: 1 })
      const store = createStore<Loose>({})
      reconcile({ price, rows: [row], more: Object.freeze([row, row]) }, store)
      expect(store.price).toBeInstanceOf(Money)
      expect(snapshot(store)).toEqual({ price, rows: [{ id: 1 }], more: [{ id: 1 }, { id: 1 }] })
      reconcile({ price, rows: [{ id: 2 }], more: [{ id: 2 }, { id: 3 }] }, store)
      expect(snapshot(store)).toEqual({ price, rows: [{ id: 2 }], more: [{ id: 2 }, { id: 3 }] })
    })
  })
})
