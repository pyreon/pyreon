/**
 * Characterization of what a store subscriber observes from `patch()` (and the
 * other write paths): how often it is called, the exact event objects (own
 * enumerable keys and their order), the mutation's own shape, and that every
 * mutation hands out a FRESH `events` array that is shared with nothing (not
 * with another mutation, not with store internals). Internal storage layout
 * changes must leave every assertion here untouched.
 */
import { signal } from '@pyreon/reactivity'
import { defineStore, resetAllStores, type MutationInfo } from '../index'

afterEach(() => resetAllStores())

const make = (id: string) =>
  defineStore(id, () => ({ a: signal(1), b: signal('x'), c: signal<number[]>([]), act: () => 0 }))()

function record(api: ReturnType<typeof make>): MutationInfo[] {
  const got: MutationInfo[] = []
  api.subscribe((m) => {
    got.push(m)
  })

  return got
}

describe('subscriber-visible mutation contract', () => {
  it('a no-op patch (every value unchanged) does not call the subscriber', () => {
    const api = make('noop')
    const got = record(api)
    api.patch({ a: 1, b: 'x' })
    api.patch({})
    expect(got).toHaveLength(0)
  })

  it('one changed field: one call, one event with own keys [key, newValue, oldValue]', () => {
    const api = make('one')
    const got = record(api)
    api.patch({ a: 2, b: 'x' })
    expect(got).toHaveLength(1)
    const m = got[0] as MutationInfo
    expect(m.storeId).toBe('one')
    expect(m.type).toBe('patch')
    expect(Array.isArray(m.events)).toBe(true)
    expect(m.events).toHaveLength(1)
    const ev = m.events[0] as object
    expect(Object.getPrototypeOf(ev)).toBe(Object.prototype)
    expect(Object.keys(ev)).toEqual(['key', 'newValue', 'oldValue'])
    expect(ev).toEqual({ key: 'a', newValue: 2, oldValue: 1 })
    expect(m.state).toEqual({ a: 2, b: 'x', c: [] })
  })

  it('two changed fields: one call, events in the patch object key order', () => {
    const api = make('two')
    const got = record(api)
    const arr = [1]
    api.patch({ c: arr, a: 3 })
    expect(got).toHaveLength(1)
    const m = got[0] as MutationInfo
    expect(m.events).toEqual([
      { key: 'c', newValue: arr, oldValue: [] },
      { key: 'a', newValue: 3, oldValue: 1 },
    ])
    expect((m.events[0] as { newValue: unknown }).newValue).toBe(arr)
    for (const ev of m.events) expect(Object.keys(ev)).toEqual(['key', 'newValue', 'oldValue'])
  })

  it('the mutation object shape: own enumerable keys and an enumerable `state`', () => {
    const api = make('shape')
    const got = record(api)
    api.patch({ a: 5 })
    const m = got[0] as MutationInfo
    expect(Object.keys(m).filter((k) => !k.startsWith('_'))).toEqual(['storeId', 'type', 'events'])
    expect(Object.getOwnPropertyDescriptor(m, 'events')).toMatchObject({ enumerable: true })
    let stateEnumerable = false
    for (const k in m) if (k === 'state') stateEnumerable = true
    expect(stateEnumerable).toBe(true)
  })

  it('direct writes and reset report through the same event shape', () => {
    const api = make('direct')
    const got = record(api)
    api.store.a.set(9)
    api.reset()
    expect(got.map((m) => [m.type, m.events])).toEqual([
      ['direct', [{ key: 'a', newValue: 9, oldValue: 1 }]],
      ['patch', [{ key: 'a', newValue: 1, oldValue: 9 }]],
    ])
  })

  it('every mutation gets a FRESH events array, shared with nothing', () => {
    const api = make('fresh')
    const got = record(api)
    api.patch({ a: 2 })
    api.patch({ a: 3 })
    api.patch((s) => s.a.set(4))
    api.store.a.set(5)
    expect(got).toHaveLength(4)
    const arrays = got.map((m) => m.events)
    expect(new Set(arrays).size).toBe(4)
    // mutating one received array changes no later mutation and no store state
    ;(arrays[0] as unknown[]).length = 0
    ;(arrays[1] as unknown[]).push({ key: 'zzz', newValue: 0, oldValue: 0 })
    api.patch({ a: 6 })
    expect((got[4] as MutationInfo).events).toEqual([{ key: 'a', newValue: 6, oldValue: 5 }])
    expect(api.state).toEqual({ a: 6, b: 'x', c: [] })
    // no events array ever contains a store signal or internal entry
    for (const m of got) for (const ev of m.events) expect(typeof ev.newValue === 'function').toBe(false)
  })

  it('functional-form patch with several writes: one call, events per changed field', () => {
    const api = make('fn')
    const got = record(api)
    api.patch((s) => {
      s.a.set(7)
      s.b.set('y')
      s.b.set('y')
    })
    expect(got).toHaveLength(1)
    expect((got[0] as MutationInfo).events).toEqual([
      { key: 'a', newValue: 7, oldValue: 1 },
      { key: 'b', newValue: 'y', oldValue: 'x' },
    ])
  })
})
