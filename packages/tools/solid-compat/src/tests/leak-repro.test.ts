/**
 * REPRODUCTION + REGRESSION — solid-compat leak-class sweep follow-up
 * to #734.
 *
 * 1. `createResource` Class F stale-resolution race (#730 charts/storage
 *    shape) — `fetchPromise` was overwritten on refetch with no signal
 *    to the old promise's handlers. SLOW old + FAST new produced the
 *    OLD value clobbering the NEW.
 *
 * 2. `createStore` per-path signal map (Class C) — `signals.Map<path,
 *    signal>` grew by one entry per UNIQUE read-path string for the
 *    store's lifetime. Dynamic key spaces (dictionaries, pagination,
 *    log streams) leaked one signal per key ever accessed.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { createResource, createStore } from '../index'
import { _STORE_SIGNAL_CACHE } from '../internal'

describe('createResource — stale-resolution race (#730 Class F shape)', () => {
  it('REGRESSION: slow original + fast refetch — fast result wins, slow ignored', async () => {
    // Two pending promises with manual resolution so we control ordering.
    let resolveSlow: ((v: string) => void) | null = null
    let resolveFast: ((v: string) => void) | null = null
    let callCount = 0
    const fetcher = () => {
      callCount++
      if (callCount === 1) {
        return new Promise<string>((res) => {
          resolveSlow = res
        })
      }
      return new Promise<string>((res) => {
        resolveFast = res
      })
    }

    // Initial value bypasses the Suspense-throw path so the test can
    // read `resource()` while in-flight (the Suspense integration
    // throws the fetchPromise when loading && current === undefined).
    const [resource, { refetch }] = createResource(fetcher, { initialValue: 'INIT' })
    // Call 1 in flight (slow).
    expect(resource.loading).toBe(true)

    // Call 2 starts before slow has settled. In the same tick it would send nothing, as in Solid.
    await Promise.resolve()
    refetch()
    expect(callCount).toBe(2)

    // Resolve fast FIRST — this is the canonical case the version-track
    // fix protects: the NEWER fetch settles first, but the OLDER fetch
    // is still pending. When OLD eventually resolves, its setData MUST
    // be discarded.
    resolveFast!('FAST')
    await new Promise<void>((r) => queueMicrotask(r))
    await new Promise<void>((r) => queueMicrotask(r))
    expect(resource()).toBe('FAST')

    // Now the OLD/slow promise resolves. Pre-fix: setData('SLOW')
    // clobbers 'FAST'. Post-fix: version mismatch → discarded.
    resolveSlow!('SLOW')
    await new Promise<void>((r) => queueMicrotask(r))
    await new Promise<void>((r) => queueMicrotask(r))

    // The critical assertion.
    expect(resource()).toBe('FAST')
  })

  it('REGRESSION: latest value survives a stale rejection', async () => {
    let rejectSlow: ((e: Error) => void) | null = null
    let resolveFast: ((v: string) => void) | null = null
    let callCount = 0
    const fetcher = () => {
      callCount++
      if (callCount === 1) {
        return new Promise<string>((_, rej) => {
          rejectSlow = rej
        })
      }
      return new Promise<string>((res) => {
        resolveFast = res
      })
    }

    const [resource, { refetch }] = createResource(fetcher, { initialValue: 'INIT' })
    await Promise.resolve()
    refetch()
    resolveFast!('OK')
    await new Promise<void>((r) => queueMicrotask(r))
    await new Promise<void>((r) => queueMicrotask(r))
    expect(resource()).toBe('OK')
    expect(resource.error).toBeUndefined()

    // Stale rejection arrives. Pre-fix: setError('BOOM') overwrites
    // the successful 'OK' state with an error from a discarded request.
    // Post-fix: version mismatch → discarded.
    rejectSlow!(new Error('BOOM'))
    await new Promise<void>((r) => queueMicrotask(r))
    await new Promise<void>((r) => queueMicrotask(r))

    expect(resource.error).toBeUndefined()
    expect(resource()).toBe('OK')
  })
})

describe('createStore — subscriber-aware signal eviction (#733 Class C shape)', () => {
  it('REGRESSION: the signals of an object do not pile up when nobody follows them any more', async () => {
    const { effect } = await import('@pyreon/reactivity')
    const [store] = createStore({ items: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, i])) })
    const { items } = store
    const signals = () => (items as unknown as Record<symbol, Map<string, unknown>>)[_STORE_SIGNAL_CACHE] as Map<string, unknown>

    // A read that nothing follows needs no signal at all.
    for (const key of Object.keys(items)) expect(items[key]).toBeTypeOf('number')
    expect(signals().size).toBe(0)

    // Each key is followed for a moment, as by a row that comes and goes.
    let most = 0
    for (const key of Object.keys(items)) {
      const follower = effect(() => void items[key])
      most = Math.max(most, signals().size)
      follower.dispose()
    }
    expect(most).toBeLessThanOrEqual(64)
  })

  it('REGRESSION: actively-subscribed signals survive the sweep (correctness preserved)', async () => {
    const { effect } = await import('@pyreon/reactivity')
    const items: Record<string, number> = {}
    for (let i = 0; i < 300; i++) items[`k${i}`] = i

    const [store, setStore] = createStore({ items })

    // ONE signal is actively tracked by an effect.
    let observed = 0
    const dispose = effect(() => {
      observed = (store.items as Record<string, number>).k0 ?? -1
    })
    expect(observed).toBe(0)

    // Generate cache pressure by reading many paths without subscribing.
    for (let i = 1; i < 300; i++) {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      ;(store.items as Record<string, number>)[`k${i}`]
    }

    // Trigger a write so the sweep fires.
    setStore('items', { ...items, k0: 42 })

    // The actively-tracked signal MUST survive — the effect re-runs.
    // Pre-sweep this passed trivially; the post-sweep correctness
    // guarantee is what this test locks in. If the sweep evicted k0
    // erroneously, observed would still be 0.
    expect(observed).toBe(42)

    dispose?.dispose()
  })
})

describe('createStore sweep — tier-aware liveness (the inline-slot hole)', () => {
  it('REGRESSION: a signal whose ONLY subscriber is a tracked effect survives the sweep', async () => {
    const { effect } = await import('@pyreon/reactivity')
    const items: Record<string, number> = {}
    for (let i = 0; i < 300; i++) items[`k${i}`] = i

    const [store, setStore] = createStore({ items })

    let observed = -1
    let runs = 0
    const dispose = effect(() => {
      runs++
      observed = (store.items as Record<string, number>).k0 ?? -1
    })
    expect(observed).toBe(0)

    // Cache pressure so the map crosses STORE_SIGNAL_SWEEP_THRESHOLD.
    for (let i = 1; i < 300; i++) void (store.items as Record<string, number>)[`k${i}`]

    // A write fires the sweep. The k0 leaf signal's ONLY subscriber is the
    // effect above, which — under two-tier tracking storage — lives in the
    // `_s1` INLINE SLOT, not in the `_s` Set. A Set-only liveness check
    // reports "unused" and evicts it.
    setStore('items', { ...items, kNew: 999 })

    // The load-bearing assertion is a LEAF write. Writing the PARENT path
    // re-notifies through the `items` signal and so re-runs the effect even
    // when k0 was wrongly evicted — which is why asserting on a parent write
    // passes against the bug.
    const runsBefore = runs
    setStore('items', 'k0', 77)

    expect(runs).toBeGreaterThan(runsBefore)
    expect(observed).toBe(77)

    dispose?.dispose()
  })
})

describe('createStore, a list that is replaced 10,000 times', () => {
  interface Row {
    id: number
    name: string
  }
  const row = (id: number): Row => ({ id, name: `n${id}` })
  const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc') as () => void
  /** What the store keeps for a list, the same for all its proxies. */
  const partOf = (list: object) => (list as Record<symbol, object>)[_STORE_SIGNAL_CACHE] as object

  it('leaves no list, no row and no proxy behind', async () => {
    const [state, set] = createStore({ items: [row(0)] })
    const held = state.items
    const old: WeakRef<object>[] = []
    for (let id = 1; id <= 10_000; id++) {
      set('items', [row(id)])
      if (id % 1000 === 0) old.push(new WeakRef(state.items), new WeakRef(state.items[0] as Row))
    }
    set('items', [row(1), row(2)])
    await later()
    collect()
    expect(old.filter((it) => it.deref())).toEqual([])

    // The first proxy reads the list of now directly, and not through those between.
    expect(held.map(({ name }) => name)).toEqual(['n1', 'n2'])
    expect(partOf(held)).toBe(partOf(state.items))
  })

  it('at a new key each time, neither', async () => {
    const [state, set] = createStore<{ byId: Record<string, Row[]> }>({ byId: {} })
    const old: WeakRef<object>[] = []
    for (let id = 1; id <= 10_000; id++) {
      set('byId', `k${id}`, [row(id)])
      old.push(new WeakRef(partOf(state.byId[`k${id}`] as Row[])))
      set('byId', `k${id}`, undefined)
    }
    await later()
    collect()
    // Some wait for a list that takes their place.
    expect(old.filter((it) => it.deref()).length).toBeLessThanOrEqual(64)
    expect(Object.keys(state.byId)).toEqual([])
  })
})
