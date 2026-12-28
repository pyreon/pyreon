/** @jsxImportSource @pyreon/solid-compat */
import { h } from '@pyreon/core'
import {
  batch,
  children,
  createComputed,
  createContext,
  createEffect,
  createMemo,
  createRenderEffect,
  createResource,
  createRoot,
  createSelector,
  createSignal,
  createStore,
  ErrorBoundary,
  For,
  getOwner,
  indexArray,
  lazy,
  mapArray,
  Match,
  mergeProps,
  on,
  onCleanup,
  onMount,
  produce,
  runWithOwner,
  Show,
  startTransition,
  Suspense,
  Switch,
  splitProps,
  untrack,
  useContext,
  useTransition,
} from '../index'
import type { Accessor, Component, ParentComponent, Setter, Signal } from '../index'

describe('@pyreon/solid-compat', () => {
  // ─── createSignal ─────────────────────────────────────────────────────

  it('createSignal returns [getter, setter] tuple', () => {
    const [count, setCount] = createSignal(0)
    expect(typeof count).toBe('function')
    expect(typeof setCount).toBe('function')
  })

  it('getter returns current value', () => {
    const [count] = createSignal(42)
    expect(count()).toBe(42)
  })

  it('setter updates value', () => {
    const [count, setCount] = createSignal(0)
    setCount(5)
    expect(count()).toBe(5)
  })

  it('setter with updater function', () => {
    const [count, setCount] = createSignal(10)
    setCount((prev) => prev + 5)
    expect(count()).toBe(15)
  })

  // ─── createSignal in component context ─────────────────────────────────

  // ─── createEffect ─────────────────────────────────────────────────────

  // ─── createRenderEffect ────────────────────────────────────────────────

  // ─── createComputed (alias) ────────────────────────────────────────────

  // ─── createMemo ───────────────────────────────────────────────────────

  it('createMemo derives computed value', () => {
    createRoot((dispose) => {
      const [count] = createSignal(3)
      const doubled = createMemo(() => count() * 2)
      expect(doubled()).toBe(6)
      dispose()
    })
  })

  it('createMemo updates when dependency changes', () => {
    createRoot((dispose) => {
      const [count, setCount] = createSignal(3)
      const doubled = createMemo(() => count() * 2)
      expect(doubled()).toBe(6)
      setCount(10)
      expect(doubled()).toBe(20)
      dispose()
    })
  })

  // ─── createRoot ───────────────────────────────────────────────────────

  it('createRoot returns value from fn', () => {
    const result = createRoot((dispose) => {
      dispose()
      return 42
    })
    expect(result).toBe(42)
  })

  // ─── batch ────────────────────────────────────────────────────────────

  // ─── untrack ──────────────────────────────────────────────────────────

  // ─── on ───────────────────────────────────────────────────────────────

  // ─── createSelector ───────────────────────────────────────────────────

  it('createSelector returns equality checker', () => {
    createRoot((dispose) => {
      const [selected, setSelected] = createSignal(1)
      const isSelected = createSelector(selected)

      expect(isSelected(1)).toBe(true)
      expect(isSelected(2)).toBe(false)

      setSelected(2)
      expect(isSelected(1)).toBe(false)
      expect(isSelected(2)).toBe(true)
      dispose()
    })
  })

  // ─── mergeProps ───────────────────────────────────────────────────────

  it('mergeProps combines objects', () => {
    const defaults = { color: 'red', size: 10 }
    const overrides = { size: 20, weight: 'bold' }
    const merged = mergeProps(defaults, overrides)
    expect((merged as Record<string, unknown>).color).toBe('red')
    expect((merged as Record<string, unknown>).size).toBe(20)
    expect((merged as Record<string, unknown>).weight).toBe('bold')
  })

  it('mergeProps preserves getters for reactivity', () => {
    const [count, setCount] = createSignal(0)
    const props = {}
    Object.defineProperty(props, 'count', {
      get: count,
      enumerable: true,
      configurable: true,
    })
    const merged = mergeProps(props)
    expect((merged as Record<string, unknown>).count).toBe(0)
    setCount(5)
    expect((merged as Record<string, unknown>).count).toBe(5)
  })

  // ─── splitProps ───────────────────────────────────────────────────────

  it('splitProps separates props', () => {
    const props = { name: 'hello', class: 'btn', onClick: () => {} }
    const [local, rest] = splitProps(props, ['name'])
    expect((local as Record<string, unknown>).name).toBe('hello')
    expect((local as Record<string, unknown>).class).toBeUndefined()
    expect((rest as Record<string, unknown>).class).toBe('btn')
    expect((rest as Record<string, unknown>).onClick).toBeDefined()
  })

  it('splitProps preserves getters', () => {
    const [count, setCount] = createSignal(0)
    const props = {} as Record<string, unknown>
    Object.defineProperty(props, 'count', {
      get: count,
      enumerable: true,
      configurable: true,
    })
    Object.defineProperty(props, 'label', {
      value: 'test',
      writable: true,
      enumerable: true,
      configurable: true,
    })

    const [local, rest] = splitProps(props as { count: number; label: string }, ['count'])
    expect((local as Record<string, unknown>).count).toBe(0)
    setCount(10)
    expect((local as Record<string, unknown>).count).toBe(10)
    expect((rest as Record<string, unknown>).label).toBe('test')
  })

  // ─── children ─────────────────────────────────────────────────────────

  it('children resolves static values', () => {
    const resolved = children(() => 'hello')
    expect(resolved()).toBe('hello')
  })

  it('children resolves function children (reactive getters)', () => {
    const resolved = children(() => (() => 'dynamic') as unknown as ReturnType<typeof h>)
    expect(resolved()).toBe('dynamic')
  })

  // ─── lazy ─────────────────────────────────────────────────────────────

  it('lazy returns a component with preload', () => {
    const Lazy = lazy(() => Promise.resolve({ default: () => h('div', null, 'loaded') }))
    expect(typeof Lazy).toBe('function')
    expect(typeof Lazy.preload).toBe('function')
  })

  it('lazy component uses __loading protocol before loaded (for Suspense)', () => {
    const Lazy = lazy(() => Promise.resolve({ default: () => h('div', null, 'loaded') }))
    // Before resolved, __loading returns true and the component renders
    // nothing — through an accessor, which renders the component once loaded.
    expect(Lazy.__loading()).toBe(true)
    const result = Lazy({})
    expect(typeof result).toBe('function')
    expect((result as () => unknown)()).toBeNull()
  })

  it('lazy component renders after loading', async () => {
    const MyComp = () => h('div', null, 'loaded')
    const Lazy = lazy(() => Promise.resolve({ default: MyComp }))

    // Trigger load
    Lazy({})
    // Wait for promise to resolve
    await Lazy.preload()

    expect(Lazy.__loading()).toBe(false)
    const result = Lazy({})
    expect(result).not.toBeNull()
  })

  it('lazy preload triggers loading', async () => {
    const MyComp = () => h('div', null, 'loaded')
    const Lazy = lazy(() => Promise.resolve({ default: MyComp }))

    const promise = Lazy.preload()
    expect(promise).toBeInstanceOf(Promise)

    await promise
    const result = Lazy({})
    expect(result).not.toBeNull()
  })

  it('lazy preload only loads once', async () => {
    let loadCount = 0
    const MyComp = () => h('div', null, 'loaded')
    const Lazy = lazy(() => {
      loadCount++
      return Promise.resolve({ default: MyComp })
    })

    const p1 = Lazy.preload()
    const p2 = Lazy.preload()
    expect(p1).toBe(p2) // same promise
    await p1
    expect(loadCount).toBe(1)
  })

  // ─── getOwner / runWithOwner ──────────────────────────────────────────

  it('getOwner returns current scope or null', () => {
    // Outside any scope, may return null
    const _outerOwner = getOwner()

    createRoot((dispose) => {
      const owner = getOwner()
      expect(owner).not.toBeNull()
      dispose()
    })
  })

  it('runWithOwner runs fn within the given scope', () => {
    createRoot((dispose) => {
      const owner = getOwner()
      let ranInScope = false

      runWithOwner(owner, () => {
        ranInScope = true
        return undefined
      })

      expect(ranInScope).toBe(true)
      dispose()
    })
  })

  it('runWithOwner with null owner', () => {
    const result = runWithOwner(null, () => 42)
    expect(result).toBe(42)
  })

  it('runWithOwner restores previous scope even on error', () => {
    createRoot((dispose) => {
      expect(() => {
        runWithOwner(null, () => {
          throw new Error('test error')
        })
      }).toThrow('test error')
      dispose()
    })
  })

  // ─── onMount / onCleanup ──────────────────────────────────────────────

  it('onMount and onCleanup are functions', () => {
    expect(typeof onMount).toBe('function')
    expect(typeof onCleanup).toBe('function')
  })

  // ─── createContext / useContext ────────────────────────────────────────

  it('createContext creates context with default value', () => {
    const Ctx = createContext('default-value')
    expect(useContext(Ctx)).toBe('default-value')
  })

  it('createContext returns object with Provider', () => {
    const Ctx = createContext('test')
    expect(typeof Ctx.Provider).toBe('function')
  })

  // ─── Re-exports ───────────────────────────────────────────────────────

  it('Show is exported', () => {
    expect(typeof Show).toBe('function')
  })

  it('Switch is exported', () => {
    expect(typeof Switch).toBe('function')
  })

  it('Match is exported', () => {
    expect(typeof Match).toBe('function')
  })

  it('For is exported', () => {
    expect(typeof For).toBe('function')
  })

  it('Suspense is exported', () => {
    expect(typeof Suspense).toBe('function')
  })

  it('ErrorBoundary is exported', () => {
    expect(typeof ErrorBoundary).toBe('function')
  })

  // ─── on() edge cases ──────────────────────────────────────────────────

  // ─── mergeProps — getter preservation ──────────────────────────────────

  it('mergeProps preserves getters for reactivity', () => {
    const source = {} as Record<string, unknown>
    Object.defineProperty(source, 'x', { get: () => 42, enumerable: true, configurable: true })
    const merged = mergeProps(source) as Record<string, unknown>
    expect(merged.x).toBe(42)
  })

  // ─── mergeProps edge cases ─────────────────────────────────────────────

  it('mergeProps with multiple sources overrides in order', () => {
    const a = { x: 1, y: 2 }
    const b = { y: 3, z: 4 }
    const c = { z: 5 }
    const merged = mergeProps(a, b, c) as Record<string, number>
    expect(merged.x).toBe(1)
    expect(merged.y).toBe(3)
    expect(merged.z).toBe(5)
  })

  it('mergeProps with empty source', () => {
    const merged = mergeProps({}, { a: 1 }) as Record<string, number>
    expect(merged.a).toBe(1)
  })

  // ─── splitProps — getter preservation ──────────────────────────────────

  it('splitProps preserves getters in picked set', () => {
    const source = {} as Record<string, unknown>
    Object.defineProperty(source, 'a', { get: () => 99, enumerable: true, configurable: true })
    source.b = 2
    const [local, rest] = splitProps(source as { a: number; b: number }, ['a'])
    expect((local as Record<string, unknown>).a).toBe(99)
    expect((rest as Record<string, unknown>).b).toBe(2)
  })

  // ─── splitProps edge cases ─────────────────────────────────────────────

  it('splitProps with getter in rest', () => {
    const [count, setCount] = createSignal(0)
    const props = {} as Record<string, unknown>
    Object.defineProperty(props, 'count', {
      get: count,
      enumerable: true,
      configurable: true,
    })
    Object.defineProperty(props, 'name', {
      value: 'test',
      writable: true,
      enumerable: true,
      configurable: true,
    })

    const [local, rest] = splitProps(props as { count: number; name: string }, ['name'])
    expect((local as Record<string, unknown>).name).toBe('test')
    expect((rest as Record<string, unknown>).count).toBe(0)
    setCount(42)
    expect((rest as Record<string, unknown>).count).toBe(42)
  })

  // ─── children edge cases ───────────────────────────────────────────────

  it('children resolves non-function values as-is', () => {
    const resolved = children(() => 42 as unknown as ReturnType<typeof h>)
    expect(resolved()).toBe(42)
  })

  it('children resolves null', () => {
    const resolved = children(() => null)
    expect(resolved()).toBeNull()
  })

  // ─── lazy edge: preload called multiple times ──────────────────────────

  it('lazy component called after preload resolves renders correctly', async () => {
    const MyComp = (props: { msg: string }) => h('span', null, props.msg)
    const Lazy = lazy(() => Promise.resolve({ default: MyComp }))

    await Lazy.preload()
    const result = Lazy({ msg: 'loaded' })
    expect(result).not.toBeNull()
  })

  // ─── createRoot restores scope ─────────────────────────────────────────

  it('createRoot restores previous scope after fn completes', () => {
    const outerOwner = getOwner()
    createRoot((dispose) => {
      const innerOwner = getOwner()
      expect(innerOwner).not.toBeNull()
      dispose()
    })
    // After createRoot, scope should be restored to outer
    const afterOwner = getOwner()
    expect(afterOwner).toBe(outerOwner)
  })

  // ─── runWithOwner restores scope ───────────────────────────────────────

  it('runWithOwner returns value from fn', () => {
    const result = runWithOwner(null, () => 'hello')
    expect(result).toBe('hello')
  })

  // ─── createSignal equals option ────────────────────────────────────────

  // ─── createSignal getter/setter identity stability ────────────────────

  // ─── createResource ──────────────────────────────────────────────────

  it('createResource with fetcher only', async () => {
    const [data] = createResource(() => Promise.resolve(42))
    expect(data()).toBeUndefined()
    expect(data.loading).toBe(true)

    await new Promise((r) => setTimeout(r, 10))

    expect(data()).toBe(42)
    expect(data.loading).toBe(false)
    expect(data.error).toBeUndefined()
    expect(data.latest).toBe(42)
  })

  it('createResource with sync fetcher', () => {
    const [data] = createResource(() => 'sync-value')
    expect(data()).toBe('sync-value')
    expect(data.loading).toBe(false)
  })

  it('createResource with source and fetcher', async () => {
    const [userId, setUserId] = createSignal(1)

    createRoot(async (dispose) => {
      const [data] = createResource(userId, async (id) => `user-${id}`)

      await new Promise((r) => setTimeout(r, 10))
      expect(data()).toBe('user-1')

      setUserId(2)
      await new Promise((r) => setTimeout(r, 10))
      expect(data()).toBe('user-2')

      dispose()
    })
  })

  it('createResource mutate updates data', async () => {
    const [data, { mutate }] = createResource(() => Promise.resolve(10))
    await new Promise((r) => setTimeout(r, 10))
    expect(data()).toBe(10)

    mutate(99)
    expect(data()).toBe(99)
    expect(data.latest).toBe(99)
  })

  it('createResource mutate with updater function', async () => {
    const [data, { mutate }] = createResource(() => Promise.resolve(10))
    await new Promise((r) => setTimeout(r, 10))

    mutate((prev) => (prev ?? 0) + 5)
    expect(data()).toBe(15)
  })

  it('createResource handles errors', async () => {
    const [data] = createResource(() => Promise.reject(new Error('fail')))
    await new Promise((r) => setTimeout(r, 10))

    // data() throws the error (ErrorBoundary catches this)
    expect(() => data()).toThrow('fail')
    expect(data.error).toBeInstanceOf(Error)
    expect(data.error?.message).toBe('fail')
    expect(data.loading).toBe(false)
  })

  it('createResource handles sync errors', () => {
    const [data] = createResource(() => {
      throw new Error('sync-fail')
    })

    // data() throws the error
    expect(() => data()).toThrow('sync-fail')
    expect(data.error?.message).toBe('sync-fail')
    expect(data.loading).toBe(false)
  })

  it('createResource with falsy source skips fetch', () => {
    let fetchCount = 0
    const [enabled] = createSignal(false)

    createRoot((dispose) => {
      createResource(enabled, () => {
        fetchCount++
        return 'fetched'
      })
      expect(fetchCount).toBe(0)
      dispose()
    })
  })

  it('createResource refetch re-fetches', async () => {
    let fetchCount = 0
    const [, { refetch }] = createResource(async () => {
      fetchCount++
      return fetchCount
    })

    await new Promise((r) => setTimeout(r, 10))
    expect(fetchCount).toBe(1)

    refetch()
    await new Promise((r) => setTimeout(r, 10))
    expect(fetchCount).toBe(2)
  })

  it('createResource .state transitions: pending → ready', async () => {
    const [data] = createResource(() => Promise.resolve(42))
    // First load, no resolved value yet, loading → pending
    expect(data.state).toBe('pending')

    await new Promise((r) => setTimeout(r, 10))

    // Resolved, not loading → ready
    expect(data.state).toBe('ready')
  })

  it('createResource .state: unresolved when source is falsy (no fetch)', () => {
    const [enabled] = createSignal(false)
    createRoot((dispose) => {
      const [data] = createResource(enabled, () => 'fetched')
      // No fetch ran, no value, not loading → unresolved
      expect(data.state).toBe('unresolved')
      dispose()
    })
  })

  it('createResource .state: refreshing on refetch with a prior value', async () => {
    let n = 0
    const [data, { refetch }] = createResource(async () => {
      n++
      return n
    })

    await new Promise((r) => setTimeout(r, 10))
    expect(data.state).toBe('ready')
    expect(data()).toBe(1)

    refetch()
    // Loading again BUT a previous value exists → refreshing (value retained)
    expect(data.state).toBe('refreshing')
    expect(data()).toBe(1)

    await new Promise((r) => setTimeout(r, 10))
    expect(data.state).toBe('ready')
    expect(data()).toBe(2)
  })

  it('createResource .state: errored when the fetch rejects', async () => {
    const [data] = createResource(() => Promise.reject(new Error('boom')))
    await new Promise((r) => setTimeout(r, 10))
    expect(data.state).toBe('errored')
  })

  it('createResource .state: ready immediately with an initialValue', () => {
    const [data] = createResource(() => 'sync', { initialValue: 'seed' })
    // Sync fetcher resolves immediately; value present, not loading → ready
    expect(data.state).toBe('ready')
  })

  // ─── createStore / produce ────────────────────────────────────────────

  it('createStore returns reactive proxy and setter', () => {
    const [store, setStore] = createStore({ count: 0, name: 'test' })
    expect(store.count).toBe(0)
    expect(store.name).toBe('test')

    setStore((s: { count: number; name: string }) => {
      s.count = 5
    })
    expect(store.count).toBe(5)
  })

  it('createStore proxy prevents direct mutation', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const [store] = createStore({ count: 0 })
    ;(store as Record<string, unknown>).count = 5
    expect(warn).toHaveBeenCalledWith(
      '[Pyreon] A store is not written into directly, so this changes nothing. Use its setter: setStore(…).',
    )
    warn.mockRestore()
  })

  it('produce creates a reusable updater', () => {
    const increment = produce<{ count: number }>((s) => {
      s.count++
    })
    const result = increment({ count: 5 })
    expect(result.count).toBe(6)
  })

  // ─── startTransition / useTransition ──────────────────────────────────

  it('startTransition runs fn synchronously', () => {
    let ran = false
    startTransition(() => {
      ran = true
    })
    expect(ran).toBe(true)
  })

  it('useTransition returns [isPending, start]', () => {
    const [isPending, start] = useTransition()
    expect(isPending()).toBe(false)
    let ran = false
    start(() => {
      ran = true
    })
    expect(ran).toBe(true)
    expect(isPending()).toBe(false)
  })

  // ─── mapArray ─────────────────────────────────────────────────────────

  it('mapArray maps items with reactive index', () => {
    createRoot((dispose) => {
      const [list] = createSignal(['a', 'b', 'c'])
      const mapped = mapArray(list, (item, index) => `${item}-${index()}`)
      expect(mapped()).toEqual(['a-0', 'b-1', 'c-2'])
      dispose()
    })
  })

  it('mapArray updates when source changes', () => {
    createRoot((dispose) => {
      const [list, setList] = createSignal([1, 2, 3])
      const doubled = mapArray(list, (item) => item * 2)
      expect(doubled()).toEqual([2, 4, 6])
      setList([4, 5])
      expect(doubled()).toEqual([8, 10])
      dispose()
    })
  })

  // ─── indexArray ───────────────────────────────────────────────────────

  it('indexArray maps items with static index', () => {
    createRoot((dispose) => {
      const [list] = createSignal(['x', 'y', 'z'])
      const mapped = indexArray(list, (item, index) => `${item()}-${index}`)
      expect(mapped()).toEqual(['x-0', 'y-1', 'z-2'])
      dispose()
    })
  })

  // ─── Type exports ─────────────────────────────────────────────────────

  it('type exports are usable', () => {
    // These are compile-time checks — just verify they don't cause runtime errors
    const _accessor: Accessor<number> = () => 42
    const _setter: Setter<number> = () => 0
    const _signal: Signal<number> = [_accessor, _setter]
    const _component: Component<{ name: string }> = () => null
    const _parent: ParentComponent<{ title: string }> = () => null
    expect(_signal).toHaveLength(2)
    expect(typeof _component).toBe('function')
    expect(typeof _parent).toBe('function')
  })

  // ─── JSX runtime ───────────────────────────────────────────────────────

  it('jsx-runtime exports are available', async () => {
    const jsxRuntime = await import('../jsx-runtime')
    expect(typeof jsxRuntime.jsx).toBe('function')
    expect(typeof jsxRuntime.jsxs).toBe('function')
    expect(typeof jsxRuntime.Fragment).toBe('symbol')
  })
})
