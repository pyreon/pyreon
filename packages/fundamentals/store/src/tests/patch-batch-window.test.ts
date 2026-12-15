/**
 * Object-form `patch()` writes its fields inside one batch window opened inline
 * (`_openBatch` / `_closeBatch` from `@pyreon/reactivity/internal`, equivalent
 * to `batch(fn)`), with and without a store subscriber. These lock the window's
 * semantics at the store level:
 *  - a throwing patch closes the window (depth restored, one flush of the
 *    writes that landed) and still reports those writes,
 *  - a patch inside an outer `batch()` defers field effects to the OUTER window,
 *  - a patch made from a subscriber, from an effect during the flush, and from a
 *    getter on the patch object (inside the write loop itself) each keep the
 *    events of the outer patch intact.
 */
import { batch, effect, signal } from '@pyreon/reactivity'
import { defineStore, resetAllStores, type MutationInfo } from '../index'

afterEach(() => resetAllStores())

const make = (id: string) =>
  defineStore(id, () => ({ a: signal(0), b: signal(0), c: signal(0) }))()

const evs = (m: MutationInfo) => m.events.map((e) => `${e.key}:${String(e.oldValue)}->${String(e.newValue)}`)

describe('patch() batch window', () => {
  for (const withSub of [false, true]) {
    const label = withSub ? 'with a subscriber' : 'without a subscriber'

    it(`${label}: a throwing value getter closes the window, flushes once, keeps the landed write`, () => {
      const api = make(`throw-${withSub}`)
      const seen: string[][] = []
      if (withSub) api.subscribe((m) => seen.push(evs(m)))
      const runs: string[] = []
      const e = effect(() => {
        runs.push(`${api.store.a()}/${api.store.b()}`)
      })
      runs.length = 0
      const arg = {
        a: 1,
        get b(): number {
          throw new Error('bad getter')
        },
      }
      expect(() => api.patch(arg)).toThrow('bad getter')
      // the landed write flushed exactly once
      expect(runs).toEqual(['1/0'])
      if (withSub) expect(seen).toEqual([['a:0->1']])
      // depth restored: a plain write outside any window fires synchronously
      api.store.c.set(5)
      api.store.a.set(2)
      expect(runs).toEqual(['1/0', '2/0'])
      e.dispose()
    })

    it(`${label}: inside an outer batch(), field effects wait for the OUTER window`, () => {
      const api = make(`nested-${withSub}`)
      const seen: string[][] = []
      if (withSub) api.subscribe((m) => seen.push(evs(m)))
      const runs: string[] = []
      const e = effect(() => {
        runs.push(`${api.store.a()}/${api.store.b()}`)
      })
      runs.length = 0
      batch(() => {
        api.patch({ a: 1 })
        expect(runs).toEqual([])
        api.patch({ b: 2 })
        expect(runs).toEqual([])
      })
      expect(runs).toEqual(['1/2'])
      if (withSub) expect(seen).toEqual([['a:0->1'], ['b:0->2']])
      e.dispose()
    })
  }

  it('a patch made FROM a subscriber is its own later mutation; the outer one is intact', () => {
    const api = make('from-sub')
    const seen: string[][] = []
    api.subscribe((m) => {
      seen.push(evs(m))
      if (m.events.some((x) => x.key === 'a')) api.patch({ c: 9 })
    })
    api.patch({ a: 1, b: 2 })
    expect(seen).toEqual([['a:0->1', 'b:0->2'], ['c:0->9']])
    expect(api.state).toEqual({ a: 1, b: 2, c: 9 })
  })

  it('a patch made by an effect during the flush merges into the ONE outer mutation', () => {
    const api = make('from-effect')
    const seen: string[][] = []
    api.subscribe((m) => seen.push(evs(m)))
    const e = effect(() => {
      if (api.store.a() === 1) api.patch({ c: 7 })
    })
    api.patch({ a: 1, b: 2 })
    expect(seen).toEqual([['a:0->1', 'b:0->2', 'c:0->7']])
    e.dispose()
  })

  it('a patch made by a getter INSIDE the write loop does not clobber the outer events', () => {
    const api = make('from-getter')
    const seen: string[][] = []
    api.subscribe((m) => seen.push(evs(m)))
    const arg = {
      a: 1,
      get b(): number {
        api.patch({ c: 3 })
        return 2
      },
    }
    api.patch(arg)
    // one mutation from the outermost patch, carrying its own writes AND the
    // nested patch's write; nothing lost, nothing duplicated
    expect(seen).toHaveLength(1)
    expect([...(seen[0] as string[])].sort()).toEqual(['a:0->1', 'b:0->2', 'c:0->3'])
    expect(api.state).toEqual({ a: 1, b: 2, c: 3 })
  })
})
