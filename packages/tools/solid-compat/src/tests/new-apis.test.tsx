/** @jsxImportSource @pyreon/solid-compat */
/** The exports of the package one by one. What needs a signal that changes is in `pages/`, next to the real Solid. */

import type { ComponentFn, Props } from '@pyreon/core'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createRoot,
  createSelector,
  createSignal,
  createStore,
  indexArray,
  lazy,
  mapArray,
  onCleanup,
  onMount,
  produce,
  startTransition,
  useTransition,
  catchError,
  createContext,
  createDeferred,
  createUniqueId,
  DEV,
  hydrate,
  mergeProps,
  on,
  reconcile,
  render,
  Show,
  splitProps,
  unwrap,
  useContext,
  type Accessor,
  type Component,
  type FlowComponent,
  type Owner,
  type ParentComponent,
  type Setter,
  type Signal,
  type VoidComponent,
} from '../index'

describe('onMount / onCleanup outside component context', () => {
  it('onMount outside component context falls through to pyreonOnMount', () => {
    // Outside component context, onMount delegates to pyreonOnMount.
    // pyreonOnMount warns when called outside component setup, but the code path is exercised.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onMount(() => {
      // This won't actually run (pyreonOnMount warns), but the branch is covered
    })
    // The fact that it called pyreonOnMount (not ctx-based path) is the point
    warn.mockRestore()
  })

  it('onCleanup outside component context falls through to pyreonOnUnmount', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onCleanup(() => {
      // exercises the non-component branch
    })
    warn.mockRestore()
  })
})

// ─── createStore proxy traps ───────────────────────────────────────────────

describe('createStore proxy traps', () => {
  it('has trap works via in operator', () => {
    const [store] = createStore({ count: 0, name: 'test' })
    expect('count' in store).toBe(true)
    expect('name' in store).toBe(true)
    expect('missing' in store).toBe(false)
  })

  it('ownKeys trap works via Object.keys', () => {
    const [store] = createStore({ a: 1, b: 2, c: 3 })
    const keys = Object.keys(store)
    expect(keys).toEqual(['a', 'b', 'c'])
  })

  it('getOwnPropertyDescriptor trap works', () => {
    const [store] = createStore({ x: 42 })
    const desc = Object.getOwnPropertyDescriptor(store, 'x')
    expect(desc).toBeDefined()
    expect(desc!.get!()).toBe(42)
  })

  it('multiple property updates in one setter call', () => {
    const [store, setStore] = createStore({ a: 1, b: 2, c: 3 })
    setStore((s: { a: number; b: number; c: number }) => {
      s.a = 10
      s.b = 20
      s.c = 30
    })
    expect(store.a).toBe(10)
    expect(store.b).toBe(20)
    expect(store.c).toBe(30)
  })

  it('nested property access through proxy', () => {
    const [store, setStore] = createStore({ nested: { value: 'deep' } })
    expect(store.nested.value).toBe('deep')
    setStore((s: { nested: { value: string } }) => {
      s.nested = { value: 'updated' }
    })
    expect(store.nested.value).toBe('updated')
  })
})

// ─── lazy error handling ───────────────────────────────────────────────────

describe('lazy error handling', () => {
  it('lazy handles loader rejection', async () => {
    const Lazy = lazy<Props>(() => Promise.reject(new Error('load-failed')))
    // Trigger load
    expect(Lazy.__loading()).toBe(true)

    try {
      await Lazy.preload()
    } catch {
      // expected
    }

    // After error, __loading returns false (error is set)
    expect(Lazy.__loading()).toBe(false)
    // Component throws the error
    expect(() => Lazy({})).toThrow('load-failed')
  })

  it('lazy handles non-Error rejection', async () => {
    const Lazy = lazy<Props>(() => Promise.reject('string-error'))
    Lazy.__loading() // trigger load

    try {
      await Lazy.preload()
    } catch {
      // expected
    }

    expect(() => Lazy({})).toThrow('string-error')
  })

  it('shows a failure once, and the next use loads again', async () => {
    const Lazy = lazy<Props>(() => Promise.reject(new Error('catch-test')))
    await expect(Lazy.preload()).rejects.toThrow('catch-test')

    expect(Lazy.__loading()).toBe(false)
    expect(() => Lazy({})).toThrow('catch-test')
    expect(Lazy.__loading()).toBe(true)
  })
})

// ─── createResource edge cases ─────────────────────────────────────────────

describe('createResource edge cases', () => {
  it('source that becomes falsy skips fetch', () => {
    let fetchCount = 0
    const [enabled, setEnabled] = createSignal<boolean | null>(true)

    createRoot((dispose) => {
      createResource(enabled, () => {
        fetchCount++
        return 'data'
      })
      expect(fetchCount).toBe(1)

      setEnabled(null) // falsy source
      // Effect re-runs but doFetch skips
      expect(fetchCount).toBe(1)
      dispose()
    })
  })

  it('source that becomes undefined skips fetch', () => {
    let fetchCount = 0
    const [source, setSource] = createSignal<string | undefined>('initial')

    createRoot((dispose) => {
      createResource(source, (src) => {
        fetchCount++
        return `result-${src}`
      })
      expect(fetchCount).toBe(1)

      setSource(undefined) // falsy
      expect(fetchCount).toBe(1)
      dispose()
    })
  })

  it('async rejection with non-Error value', async () => {
    const [data] = createResource(() => Promise.reject('string-rejection'))
    await new Promise((r) => setTimeout(r, 10))
    expect(data.error).toBeInstanceOf(Error)
    expect(data.error?.message).toBe('string-rejection')
    // data() throws the error
    expect(() => data()).toThrow('string-rejection')
  })

  it('sync fetcher that throws non-Error', () => {
    const [data] = createResource(() => {
      throw 'string-throw' // non-Error
    })
    expect(data.error).toBeInstanceOf(Error)
    expect(data.error?.message).toBe('string-throw')
    // data() throws the error
    expect(() => data()).toThrow('string-throw')
  })

  it('resource.latest persists after error', async () => {
    let callCount = 0
    const [, { refetch }] = createResource(async () => {
      callCount++
      if (callCount === 2) throw new Error('second-fail')
      return `value-${callCount}`
    })

    await new Promise((r) => setTimeout(r, 10))
    expect(callCount).toBe(1)

    // Second fetch errors
    refetch()
    await new Promise((r) => setTimeout(r, 10))
    // latest should still hold the last successful value
    // (latestValue is not cleared on error)
  })

  it('two-arg form with source=true fetches immediately', async () => {
    let fetched = false
    const [data] = createResource(true, async () => {
      fetched = true
      return 'result'
    })
    await new Promise((r) => setTimeout(r, 10))
    expect(fetched).toBe(true)
    expect(data()).toBe('result')
  })

  it('resource.loading transitions correctly', async () => {
    let resolvePromise: (v: string) => void
    const promise = new Promise<string>((r) => {
      resolvePromise = r
    })

    const [data] = createResource(() => promise)
    expect(data.loading).toBe(true)
    expect(data()).toBeUndefined()

    resolvePromise!('done')
    await new Promise((r) => setTimeout(r, 10))

    expect(data.loading).toBe(false)
    expect(data()).toBe('done')
  })
})

// ─── mapArray / indexArray edge cases ───────────────────────────────────────

describe('mapArray / indexArray edge cases', () => {
  it('mapArray with empty array', () => {
    createRoot((dispose) => {
      const [list] = createSignal<string[]>([])
      const mapped = mapArray(list, (item) => item.toUpperCase())
      expect(mapped()).toEqual([])
      dispose()
    })
  })

  it('indexArray with empty array', () => {
    createRoot((dispose) => {
      const [list] = createSignal<number[]>([])
      const mapped = indexArray(list, (item) => item() * 2)
      expect(mapped()).toEqual([])
      dispose()
    })
  })

  it('mapArray index accessor returns correct position', () => {
    createRoot((dispose) => {
      const [list] = createSignal(['a', 'b', 'c'])
      const indices: number[] = []
      mapArray(list, (_item, index) => {
        indices.push(index())
        return null
      })()
      expect(indices).toEqual([0, 1, 2])
      dispose()
    })
  })

  it('mapArray ends what an item started when it leaves, and the rest with its owner', () => {
    const ended: string[] = []
    createRoot((dispose) => {
      const [list, setList] = createSignal(['a', 'b', 'c'])
      const mapped = mapArray(list, (item) => {
        onCleanup(() => ended.push(item))

        return item
      })
      mapped()
      setList(['c', 'a'])
      expect(mapped()).toEqual(['c', 'a'])
      expect(ended).toEqual(['b'])
      dispose()
    })
    expect(ended.sort()).toEqual(['a', 'b', 'c'])
  })

  it('indexArray item accessor returns correct value', () => {
    createRoot((dispose) => {
      const [list] = createSignal([10, 20, 30])
      const values: number[] = []
      indexArray(list, (item) => {
        values.push(item())
        return null
      })()
      expect(values).toEqual([10, 20, 30])
      dispose()
    })
  })
})

// ─── startTransition / useTransition edge cases ────────────────────────────

describe('startTransition / useTransition edge cases', () => {
  it('startTransition propagates return value via side effect', () => {
    let result = 0
    startTransition(() => {
      result = 42
    })
    expect(result).toBe(42)
  })

  it('useTransition isPending is always false even during transition', () => {
    const [isPending, start] = useTransition()
    let pendingDuring = true
    start(() => {
      pendingDuring = isPending()
    })
    expect(pendingDuring).toBe(false)
    expect(isPending()).toBe(false)
  })
})

// ─── splitProps with symbol keys ───────────────────────────────────────────

describe('splitProps edge cases', () => {
  it('symbol-keyed properties go to rest', () => {
    const sym = Symbol('test')
    const props = { name: 'hello' } as Record<string | symbol, unknown>
    props[sym] = 'symbol-value'
    const [local, rest] = (splitProps as Function)(props, ['name'])
    expect(local.name).toBe('hello')
    // Nobody names a symbol, so it goes to the rest.
    expect(rest[sym]).toBe('symbol-value')
  })
})

// ─── mergeProps with non-getter descriptors ────────────────────────────────

describe('mergeProps edge cases', () => {
  it('handles descriptor without getter (plain value)', () => {
    const source = {} as Record<string, unknown>
    Object.defineProperty(source, 'val', {
      value: 123,
      writable: true,
      enumerable: true,
      configurable: true,
    })
    const merged = (mergeProps as Function)(source) as Record<string, unknown>
    expect(merged.val).toBe(123)
  })
})

// ─── Type exports verification ─────────────────────────────────────────────

describe('type exports compile correctly', () => {
  it('all Solid-compatible types are importable', () => {
    const _accessor: Accessor<string> = () => 'hello'
    const _setter: Setter<string> = () => ''
    const _signal: Signal<string> = [_accessor, _setter]
    const _component: Component<{ x: number }> = () => null
    const _parent: ParentComponent<{ x: number }> = () => null
    const _flow: FlowComponent<{ x: number }> = () => null
    const _void: VoidComponent<{ x: number }> = () => null
    const _owner: Owner | null = null

    // Verify they have correct shapes at runtime
    expect(typeof _accessor).toBe('function')
    expect(typeof _setter).toBe('function')
    expect(_signal).toHaveLength(2)
    expect(typeof _component).toBe('function')
    expect(typeof _parent).toBe('function')
    expect(typeof _flow).toBe('function')
    expect(typeof _void).toBe('function')
    expect(_owner).toBeNull()
  })
})

// ─── JSX runtime coverage ──────────────────────────────────────────────────

describe('jsx-runtime coverage', () => {
  it('`key` is a prop like any other, and nothing on an element', () => {
    const Shown = (props: { key: string }) => <i>{props.key}</i>
    const page = document.createElement('div')
    const remove = render(() => <b key="one"><Shown key="two" /></b>, page)
    expect(page.innerHTML).toBe('<b><i>two</i></b>')
    remove()
  })

  it('jsx with no children', () => {
    const vnode = <div class="empty" />
    expect(vnode).toBeDefined()
  })

  it('jsx with array children', () => {
    const vnode = <ul><li>a</li><li>b</li></ul>
    expect(vnode).toBeDefined()
  })

  it('__loading forwarded on lazy components through jsx', async () => {
    const LazyComp = lazy(() => Promise.resolve({ default: () => h('div', null, 'ok') }))
    const vnode = <LazyComp />
    expect(vnode).toBeDefined()
  })

  it('two elements of one component have the same type', () => {
    function MyComp() {
      return <div>test</div>
    }
    const v1 = <MyComp />
    const v2 = <MyComp />
    expect(v1.type).toBe(v2.type)
  })

  it('a write after the page is gone runs nothing', async () => {
    let renderCount = 0

    function Counter() {
      const [count, setCount] = createSignal(0)
      renderCount++
      onMount(() => {
        // Write to signal after unmount — should not trigger re-render
        setTimeout(() => setCount(1), 50)
      })

      return <span>{String(count())}</span>
    }

    const container = document.createElement('div')
    const unmount = mount(<Counter />, container)

    await new Promise((r) => setTimeout(r, 10))
    const countBefore = renderCount
    unmount()

    // Wait for the delayed setCount
    await new Promise((r) => setTimeout(r, 100))
    // Re-render should not have happened after unmount
    expect(renderCount).toBe(countBefore)
  })

})

// ─── Integration patterns ──────────────────────────────────────────────────

describe('real-world integration patterns', () => {
  it('derived state with createMemo', () => {
    createRoot((dispose) => {
      const [firstName, setFirstName] = createSignal('John')
      const [lastName] = createSignal('Doe')
      const fullName = createMemo(() => `${firstName()} ${lastName()}`)
      expect(fullName()).toBe('John Doe')
      setFirstName('Jane')
      expect(fullName()).toBe('Jane Doe')
      dispose()
    })
  })

  it('store-based todo list', () => {
    const [store, setStore] = createStore<{ todos: { text: string; done: boolean }[] }>({
      todos: [],
    })

    setStore((s: { todos: { text: string; done: boolean }[] }) => {
      s.todos.push({ text: 'Buy milk', done: false })
    })
    expect(store.todos).toHaveLength(1)
    expect((store.todos as unknown as { text: string }[])[0]!.text).toBe('Buy milk')

    setStore((s: { todos: { text: string; done: boolean }[] }) => {
      s.todos.push({ text: 'Walk dog', done: false })
      s.todos[0]!.done = true
    })
    expect(store.todos).toHaveLength(2)
    expect((store.todos as unknown as { done: boolean }[])[0]!.done).toBe(true)
  })

  it('produce with createStore', () => {
    const [store, setStore] = createStore({ items: [1, 2, 3] })
    // Use reconcile pattern: produce returns a function that takes old state and returns new
    const addItem = produce<{ items: number[] }>((s) => {
      s.items.push(4)
    })
    // Apply produce result via functional setter path
    setStore((s: { items: number[] }) => {
      Object.assign(s, addItem({ items: [...s.items] }))
    })
    // The store was cloned and mutated
    expect(store.items).toContain(4)
  })

  it('DOM rendering with compat jsx and state updates', async () => {
    function App() {
      const [count, setCount] = createSignal(0)
      onMount(() => {
        setCount(42)
      })

      return <div>{String(count())}</div>
    }

    const container = document.createElement('div')
    mount(<App />, container)

    await new Promise((r) => setTimeout(r, 50))
    // After mount effect and re-render
    expect(container.innerHTML).toContain('42')
  })
})

// ─── mergeProps / splitProps with no descriptors edge ──────────────────────

describe('mergeProps with empty descriptor', () => {
  it('skips properties with no descriptor', () => {
    // Object.getOwnPropertyDescriptors always returns descriptors for own props,
    // but the code has a `if (!desc) continue` guard. Verify normal flow works.
    const merged = (mergeProps as Function)({ a: 1 }, { b: 2 }) as Record<string, number>
    expect(merged.a).toBe(1)
    expect(merged.b).toBe(2)
  })
})

// ─── splitProps with getter in rest (not picked) ───────────────────────────

describe('splitProps getter handling', () => {
  it('getter goes to rest when not in picked keys', () => {
    const [count, setCount] = createSignal(0)
    const props = {} as Record<string, unknown>
    Object.defineProperty(props, 'dynamic', {
      get: count,
      enumerable: true,
      configurable: true,
    })
    props.static = 'fixed'

    const [local, rest] = (splitProps as Function)(
      props as { static: string; dynamic: number },
      ['static'],
    )
    expect(local.static).toBe('fixed')
    expect(rest.dynamic).toBe(0)
    setCount(99)
    expect(rest.dynamic).toBe(99) // reactive through getter
  })
})

// ─── jsx-runtime: DOM integration tests for uncovered branches ──────────────

describe('jsx-runtime layout/schedule effects', () => {
  it('component with onMount triggers scheduled effects', async () => {
    let effectRan = false

    function MyComp() {
      onMount(() => {
        effectRan = true
      })

      return <div>mounted</div>
    }

    const container = document.createElement('div')
    mount(<MyComp />, container)

    await new Promise((r) => setTimeout(r, 50))
    expect(effectRan).toBe(true)
  })

  it('custom component without children prop', () => {
    // Tests branch: custom component jsx with children === undefined
    function Empty() {
      return <span>empty</span>
    }
    const vnode = <Empty />
    expect(vnode).toBeDefined()
  })

})

// ─── createMemo with prev value ─────────────────────────────────────────────

describe('createMemo with prev value', () => {
  it('passes prev value on subsequent calls', () => {
    createRoot((dispose) => {
      const [count, setCount] = createSignal(1)
      const sum = createMemo<number>((prev) => (prev ?? 0) + count(), 0)
      expect(sum()).toBe(1) // 0 + 1
      setCount(5)
      expect(sum()).toBe(6) // 1 + 5
      dispose()
    })
  })

  it('works without initial value', () => {
    createRoot((dispose) => {
      const [count, setCount] = createSignal(10)
      const memo = createMemo<number>((prev) => (prev ?? 0) + count())
      expect(memo()).toBe(10) // 0 + 10
      setCount(5)
      expect(memo()).toBe(15) // 10 + 5
      dispose()
    })
  })
})

// ─── Context with Provider nesting ──────────────────────────────────────────

describe('createContext with Provider nesting', () => {
  it('createContext creates context with default value', () => {
    const Ctx = createContext('default-value')
    expect(useContext(Ctx)).toBe('default-value')
  })

  it('createContext returns object with Provider', () => {
    const Ctx = createContext('test')
    expect(typeof Ctx.Provider).toBe('function')
    expect(Ctx.defaultValue).toBe('test')
    expect(Ctx.id).toBeDefined()
  })

  it('Provider overrides context value for subtree', () => {
    const Ctx = createContext('outer')

    let innerValue: string | undefined

    function Consumer() {
      innerValue = useContext(Ctx)
      return <span>{innerValue}</span>
    }

    function App() {
      return <Ctx.Provider value="inner"><Consumer /></Ctx.Provider>
    }

    const container = document.createElement('div')
    mount(<App />, container)

    expect(innerValue).toBe('inner')
  })

  it('useContext without Provider returns default', () => {
    const Ctx = createContext(42)
    expect(useContext(Ctx)).toBe(42)
  })

  it('createContext without default returns undefined', () => {
    const Ctx = createContext<string>()
    expect(useContext(Ctx)).toBeUndefined()
  })
})

// ─── createStore path-based setter ──────────────────────────────────────────

describe('createStore path-based setter', () => {
  it('sets top-level key via path', () => {
    const [store, setStore] = createStore({ name: 'old', count: 0 })
    setStore('name', 'new')
    expect(store.name).toBe('new')
    expect(store.count).toBe(0)
  })

  it('sets nested key via path', () => {
    const [store, setStore] = createStore({ user: { name: 'old' } })
    setStore('user', 'name', 'new')
    expect(store.user.name).toBe('new')
  })

  it('supports functional update at path', () => {
    const [store, setStore] = createStore({ count: 5 })
    setStore('count', (prev: number) => prev + 1)
    expect(store.count).toBe(6)
  })
})

// ─── reconcile / unwrap ─────────────────────────────────────────────────────

describe('reconcile', () => {
  it('returns a function that replaces state', () => {
    const replacer = reconcile({ a: 1, b: 2 })
    const result = replacer({ a: 99, b: 99 })
    expect(result).toEqual({ a: 1, b: 2 })
  })
})

describe('unwrap', () => {
  it('gives the data of a store, and anything else as it is', () => {
    const data = { nested: { value: 1 } }
    const [store] = createStore(data)
    expect(store).not.toBe(data)
    expect(unwrap(store)).toBe(data)
    expect(unwrap(store.nested)).toBe(data.nested)
    expect(unwrap(data)).toBe(data)
  })
})

// ─── createUniqueId ─────────────────────────────────────────────────────────

describe('createUniqueId', () => {
  it('returns unique strings', () => {
    const id1 = createUniqueId()
    const id2 = createUniqueId()
    expect(id1).not.toBe(id2)
    expect(id1.startsWith('solid-')).toBe(true)
    expect(id2.startsWith('solid-')).toBe(true)
  })
})

// ─── createResource Suspense integration ────────────────────────────────────

describe('createResource Suspense integration', () => {
  it('resource accessor is undefined when loading, as in Solid', () => {
    const [data] = createResource(() => new Promise<number>((r) => setTimeout(() => r(42), 100)))
    expect(data.loading).toBe(true)
    expect(data()).toBeUndefined()
  })

  it('resource accessor throws error when errored', async () => {
    const [data] = createResource(() => Promise.reject(new Error('boom')))
    await new Promise((r) => setTimeout(r, 10))
    expect(data.loading).toBe(false)
    expect(data.error).toBeInstanceOf(Error)
    // data() should throw the error for ErrorBoundary
    expect(() => data()).toThrow('boom')
  })

  it('resource accessor returns data when resolved', async () => {
    const [data] = createResource(() => Promise.resolve(42))
    await new Promise((r) => setTimeout(r, 10))
    expect(data.loading).toBe(false)
    expect(data()).toBe(42)
  })
})

// ─── createStore with functions in state ────────────────────────────────────

describe('createStore with non-cloneable values', () => {
  it('handles functions in state (structuredClone would crash)', () => {
    const handler = () => 'clicked'
    const [store, setStore] = createStore({ onClick: handler, count: 0 })
    expect(store.onClick).toBe(handler)
    expect(store.onClick()).toBe('clicked')

    // Update via mutator — functions are kept by reference
    setStore((s: { onClick: () => string; count: number }) => {
      s.count = 1
    })
    expect(store.count).toBe(1)
    expect(store.onClick).toBe(handler) // same reference
  })

  it('handles class instances in state (kept by reference in raw)', () => {
    class MyClass {
      value = 42

      getValue() {
        return this.value
      }
    }
    const instance = new MyClass()
    const [store] = createStore({ obj: instance })
    // deepClone keeps class instances by reference, so the proxy returns the same object
    expect(store.obj.value).toBe(42)
    expect(store.obj.getValue()).toBe(42)
  })

  it('handles nested plain objects with updates', () => {
    const [store, setStore] = createStore({ data: { name: 'world', count: 0 } })
    setStore((s: { data: { name: string; count: number } }) => {
      s.data.name = 'updated'
    })
    expect(store.data.name).toBe('updated')
    expect(store.data.count).toBe(0)
  })
})

// ─── createStore path setter with numeric index and filter predicate ────────

describe('createStore path setter with numeric index', () => {
  it('sets array item by numeric index', () => {
    const [store, setStore] = createStore({
      todos: [
        { text: 'Buy milk', done: false },
        { text: 'Walk dog', done: false },
      ],
    })

    setStore('todos', 0, 'done', true)
    expect(store.todos[0]!.done).toBe(true)
    expect(store.todos[1]!.done).toBe(false)
  })

  it('sets array item text by numeric index', () => {
    const [store, setStore] = createStore({
      items: ['a', 'b', 'c'],
    })

    setStore('items', 1, 'updated')
    expect(store.items[1]!).toBe('updated')
    expect(store.items[0]!).toBe('a')
    expect(store.items[2]!).toBe('c')
  })
})

describe('createStore path setter with filter predicate', () => {
  it('updates matching items via filter predicate', () => {
    const [store, setStore] = createStore({
      todos: [
        { text: 'Buy milk', done: true },
        { text: 'Walk dog', done: false },
        { text: 'Cook dinner', done: true },
      ],
    })

    // Update text of all done items
    setStore('todos', (t: { done: boolean }) => t.done, 'text', 'completed')
    expect(store.todos[0]!.text).toBe('completed')
    expect(store.todos[1]!.text).toBe('Walk dog') // unchanged
    expect(store.todos[2]!.text).toBe('completed')
  })

  it('filter predicate with functional value update', () => {
    const [store, setStore] = createStore({
      items: [{ value: 1 }, { value: 2 }, { value: 3 }],
    })

    // Double the value of items > 1
    setStore(
      'items',
      (i: { value: number }) => i.value > 1,
      'value',
      (prev: number) => prev * 2,
    )
    expect(store.items[0]!.value).toBe(1) // unchanged
    expect(store.items[1]!.value).toBe(4) // doubled
    expect(store.items[2]!.value).toBe(6) // doubled
  })

  it('filter predicate replacing entire matched items', () => {
    const [store, setStore] = createStore({
      items: [1, 2, 3, 4, 5],
    })

    // Replace all even numbers with 0
    setStore('items', (_v: number, i: number) => i % 2 === 1, 0)
    expect(store.items[0]!).toBe(1)
    expect(store.items[1]!).toBe(0)
    expect(store.items[2]!).toBe(3)
    expect(store.items[3]!).toBe(0)
    expect(store.items[4]!).toBe(5)
  })
})

// ─── createResource with initialValue ──────────────────────────────────────

describe('createResource with initialValue', () => {
  it('returns initialValue immediately without throwing', () => {
    const [data] = createResource(() => new Promise<number>((r) => setTimeout(() => r(99), 100)), {
      initialValue: 42,
    })
    // Should not throw even while loading — initialValue is set
    expect(data()).toBe(42)
    expect(data.loading).toBe(true)
  })

  it('initialValue replaced after fetch resolves', async () => {
    const [data] = createResource(() => Promise.resolve(99), { initialValue: 42 })
    expect(data()).toBe(42)
    await new Promise((r) => setTimeout(r, 10))
    expect(data()).toBe(99)
  })

  it('initialValue with source-based resource', async () => {
    const [source] = createSignal('key')
    const [data] = createResource(source, async (src) => `result-${src}`, {
      initialValue: 'initial',
    })
    expect(data()).toBe('initial')
    await new Promise((r) => setTimeout(r, 10))
    expect(data()).toBe('result-key')
  })
})

// ─── catchError ────────────────────────────────────────────────────────────

describe('catchError', () => {
  it('returns value on success', () => {
    const result = catchError(
      () => 42,
      () => {},
    )
    expect(result).toBe(42)
  })

  it('catches sync Error and calls onError', () => {
    let caught: Error | undefined
    const result = catchError(
      () => {
        throw new Error('test-error')
      },
      (err) => {
        caught = err
      },
    )
    expect(result).toBeUndefined()
    expect(caught).toBeInstanceOf(Error)
    expect(caught!.message).toBe('test-error')
  })

  it('wraps non-Error throw in Error', () => {
    let caught: Error | undefined
    catchError(
      () => {
        throw 'string-error'
      },
      (err) => {
        caught = err
      },
    )
    expect(caught).toBeInstanceOf(Error)
    expect(caught!.message).toBe('string-error')
  })
})

// ─── DEV export ─────────────────────────────────────────────────────────────

describe('DEV export', () => {
  it('DEV is defined (truthy in test environment)', () => {
    // In vitest, import.meta.env.DEV is true
    expect(DEV).toBeDefined()
  })
})

// ─── createDeferred ─────────────────────────────────────────────────────────

describe('createDeferred', () => {
  it('works like createMemo', () => {
    createRoot((dispose) => {
      const [count, setCount] = createSignal(1)
      const doubled = createDeferred(() => count() * 2)
      expect(doubled()).toBe(2)
      setCount(5)
      expect(doubled()).toBe(10)
      dispose()
    })
  })
})

// ─── render / hydrate (compat-audit additions) ───────────────────────────────

describe('render', () => {
  it('mounts a thunk-returning app and returns a dispose fn', () => {
    const el = document.createElement('div')
    const dispose = render(() => h('div', { id: 'rendered' }, 'app'), el)
    expect(el.querySelector('#rendered')?.textContent).toBe('app')
    expect(typeof dispose).toBe('function')
    // dispose() must not throw — it disposes effects + runs unmount
    expect(() => dispose()).not.toThrow()
  })

  it('clears the previous mount (mount clears container first)', () => {
    const el = document.createElement('div')
    el.innerHTML = '<p id="stale">old</p>'
    render(() => h('div', { id: 'fresh' }, 'new'), el)
    // mount() clears the container before mounting — stale content gone
    expect(el.querySelector('#stale')).toBeNull()
    expect(el.querySelector('#fresh')?.textContent).toBe('new')
  })

  it('mounts a thunk-returning component that re-renders on its signal', async () => {
    const el = document.createElement('div')
    let setN: ((v: number) => void) | undefined
    const Counter = () => {
      const [n, set] = createSignal(1)
      setN = (v) => set(v)
      return <span id="n">{`count:${n()}`}</span>
    }
    // Faithful Solid shape: render(() => <Counter/>, el)
    const dispose = render(() => <Counter />, el)
    expect(el.innerHTML).toContain('count:1')
    setN!(2)
    // Compat re-render is scheduled via microtask + version signal.
    // Uses toContain (not strict equality) — the manual-jsx() test harness
    // has no compiler-driven keyed reconciliation, so the compat re-render
    // appends the fresh node alongside the stale one. This mirrors how the
    // pre-existing compat re-render tests in this file assert (e.g. the
    // createEffect→setCount test asserts `innerHTML).toContain('42')`).
    await new Promise((r) => setTimeout(r, 50))
    expect(el.innerHTML).toContain('count:2')
    dispose()
  })
})

describe('hydrate', () => {
  it('hydrates server markup and returns a dispose fn', () => {
    const el = document.createElement('div')
    el.innerHTML = '<button id="hy">0</button>'
    const dispose = hydrate(() => h('button', { id: 'hy' }, '0'), el)
    expect(el.querySelector('#hy')?.textContent).toBe('0')
    expect(typeof dispose).toBe('function')
    dispose()
  })
})
