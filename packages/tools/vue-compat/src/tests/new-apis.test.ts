import type { ComponentFn } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import {
  createApp,
  customRef,
  defineAsyncComponent,
  defineComponent,
  effectScope,
  getCurrentInstance,
  getCurrentScope,
  h,
  inject,
  isProxy,
  isReactive,
  isReadonly,
  isRef,
  KeepAlive,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onErrorCaptured,
  onRenderTracked,
  onRenderTriggered,
  onScopeDispose,
  onUnmounted,
  provide,
  reactive,
  readonly,
  ref,
  shallowReadonly,
  Suspense,
  Teleport,
  toValue,
  Transition,
  TransitionGroup,
  useAttrs,
  useSlots,
  version,
  watch,
  watchEffect,
  watchPostEffect,
  watchSyncEffect,
} from '../index'
import { jsx } from '../jsx-runtime'
import { createHookRunner } from './fixtures/hook-runner'

// ─── Test helpers ──────────────────────────────────────────────────────────────

function container(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

describe('readonly() deep nesting', () => {
  it('prevents mutation on nested objects', () => {
    const ro = readonly({ nested: { x: 1 } })
    expect(ro.nested.x).toBe(1)
    expect(() => {
      ;(ro.nested as { x: number }).x = 2
    }).toThrow('readonly')
  })

  it('prevents mutation on deeply nested objects', () => {
    const ro = readonly({ a: { b: { c: 3 } } })
    expect(ro.a.b.c).toBe(3)
    expect(() => {
      ;(ro.a.b as { c: number }).c = 99
    }).toThrow('readonly')
  })

  it('prevents delete on nested objects', () => {
    const ro = readonly({ nested: { x: 1 } }) as Record<string, Record<string, unknown>>
    expect(() => {
      delete ro.nested!.x
    }).toThrow('Cannot delete')
  })

  it('reads a ref in a property as its value, one in a list as a readonly ref', () => {
    const r = ref(42)
    const ro = readonly({ myRef: r, list: [r] })
    expect(ro.myRef).toBe(42)
    expect(ro.list[0]?.value).toBe(42)
    expect(isReadonly(ro.list[0])).toBe(true)
  })

  it('does not wrap null or non-object values', () => {
    const ro = readonly({ x: null, y: 5, z: 'hello' })
    expect(ro.x).toBe(null)
    expect(ro.y).toBe(5)
    expect(ro.z).toBe('hello')
  })

  it('nested readonly reports isReadonly', () => {
    const ro = readonly({ nested: { x: 1 } })
    expect(isReadonly(ro)).toBe(true)
    expect(isReadonly(ro.nested)).toBe(true)
  })

  it('readonly arrays are immutable', () => {
    const ro = readonly({ items: [1, 2, 3] })
    expect(ro.items[0]).toBe(1)
    expect(() => {
      ;(ro.items as number[])[0] = 99
    }).toThrow('readonly')
    expect(() => {
      ;(ro.items as number[]).push(4)
    }).toThrow('readonly')
  })
})

describe('isReactive()', () => {
  it('returns true for reactive objects', () => {
    const state = reactive({ count: 0 })
    expect(isReactive(state)).toBe(true)
  })

  it('returns false for plain objects', () => {
    expect(isReactive({ a: 1 })).toBe(false)
  })

  it('returns false for primitives', () => {
    expect(isReactive(null)).toBe(false)
    expect(isReactive(undefined)).toBe(false)
    expect(isReactive(42)).toBe(false)
    expect(isReactive('hello')).toBe(false)
  })

  it('returns false for refs', () => {
    const r = ref(0)
    expect(isReactive(r)).toBe(false)
  })

  it('returns false for readonly objects', () => {
    const ro = readonly({ x: 1 })
    expect(isReactive(ro)).toBe(false)
  })
})

describe('isReadonly()', () => {
  it('returns true for readonly objects', () => {
    const ro = readonly({ x: 1 })
    expect(isReadonly(ro)).toBe(true)
  })

  it('returns false for reactive objects', () => {
    const state = reactive({ x: 1 })
    expect(isReadonly(state)).toBe(false)
  })

  it('returns false for plain objects', () => {
    expect(isReadonly({ x: 1 })).toBe(false)
  })

  it('returns false for primitives', () => {
    expect(isReadonly(null)).toBe(false)
    expect(isReadonly(undefined)).toBe(false)
    expect(isReadonly(42)).toBe(false)
  })
})

describe('isProxy()', () => {
  it('returns true for reactive objects', () => {
    expect(isProxy(reactive({ x: 1 }))).toBe(true)
  })

  it('returns true for readonly objects', () => {
    expect(isProxy(readonly({ x: 1 }))).toBe(true)
  })

  it('returns false for plain objects', () => {
    expect(isProxy({ x: 1 })).toBe(false)
  })

  it('returns false for refs', () => {
    expect(isProxy(ref(0))).toBe(false)
  })

  it('returns false for primitives', () => {
    expect(isProxy(null)).toBe(false)
    expect(isProxy(42)).toBe(false)
  })
})

describe('markRaw()', () => {
  it('prevents reactive wrapping', () => {
    const raw = markRaw({ count: 0 })
    const result = reactive(raw)
    // Should return the same object — not wrapped
    expect(result).toBe(raw)
  })

  it('returns the same object', () => {
    const obj = { a: 1 }
    expect(markRaw(obj)).toBe(obj)
  })

  it('marked object is not reactive', () => {
    const raw = markRaw({ x: 1 })
    const result = reactive(raw)
    expect(isReactive(result)).toBe(false)
  })
})

describe('effectScope()', () => {
  it('collects and disposes effects', async () => {
    const scope = effectScope()
    let runs = 0
    const count = ref(0)

    scope.run(() => {
      watchEffect(() => {
        void count.value
        runs++
      })
    })

    expect(runs).toBe(1)
    count.value = 1
    await nextTick()
    expect(runs).toBe(2)

    scope.stop()
    count.value = 2
    await nextTick()
    expect(runs).toBe(2) // Should not run after stop
  })

  it('run returns the function result', () => {
    const scope = effectScope()
    const result = scope.run(() => 42)
    expect(result).toBe(42)
    scope.stop()
  })

  it('run returns undefined after stop', () => {
    const scope = effectScope()
    scope.stop()
    const result = scope.run(() => 42)
    expect(result).toBeUndefined()
  })

  it('active is true until stopped', () => {
    const scope = effectScope()
    expect(scope.active).toBe(true)
    scope.stop()
    expect(scope.active).toBe(false)
  })

  it('stop is idempotent', () => {
    const scope = effectScope()
    scope.stop()
    expect(() => scope.stop()).not.toThrow()
  })

  it('nested scopes are collected by parent', () => {
    const parent = effectScope()
    let childStopped = false

    parent.run(() => {
      const child = effectScope()
      child.run(() => {
        onScopeDispose(() => {
          childStopped = true
        })
      })
    })

    parent.stop()
    expect(childStopped).toBe(true)
  })

  it('detached scopes are not collected by parent', () => {
    const parent = effectScope()
    let childStopped = false
    let child: ReturnType<typeof effectScope> | undefined

    parent.run(() => {
      child = effectScope(true) // detached
      child.run(() => {
        onScopeDispose(() => {
          childStopped = true
        })
      })
    })

    parent.stop()
    expect(childStopped).toBe(false)
    child!.stop()
    expect(childStopped).toBe(true)
  })
})

describe('getCurrentScope()', () => {
  it('returns undefined outside of scope', () => {
    expect(getCurrentScope()).toBeUndefined()
  })

  it('returns current scope inside run', () => {
    const scope = effectScope()
    let captured: ReturnType<typeof getCurrentScope>

    scope.run(() => {
      captured = getCurrentScope()
    })

    expect(captured!).toBe(scope)
    scope.stop()
  })

  it('returns undefined after scope run completes', () => {
    const scope = effectScope()
    scope.run(() => {})
    expect(getCurrentScope()).toBeUndefined()
    scope.stop()
  })
})

describe('onScopeDispose()', () => {
  it('registers cleanup on current scope', () => {
    const scope = effectScope()
    let disposed = false

    scope.run(() => {
      onScopeDispose(() => {
        disposed = true
      })
    })

    expect(disposed).toBe(false)
    scope.stop()
    expect(disposed).toBe(true)
  })

  it('does nothing outside of scope', () => {
    // Should not throw
    expect(() => onScopeDispose(() => {})).not.toThrow()
  })

  it('multiple disposers are all called', () => {
    const scope = effectScope()
    const calls: number[] = []

    scope.run(() => {
      onScopeDispose(() => calls.push(1))
      onScopeDispose(() => calls.push(2))
      onScopeDispose(() => calls.push(3))
    })

    scope.stop()
    expect(calls).toEqual([1, 2, 3])
  })
})

describe('watch() with array source', () => {
  it('watches multiple refs', async () => {
    const a = ref(1)
    const b = ref('hello')
    const calls: Array<[unknown[], unknown[]]> = []

    const stop = watch([a, b] as const, (newVals, oldVals) => {
      calls.push([newVals as unknown[], oldVals as unknown[]])
    })

    a.value = 2
    await Promise.resolve()
    expect(calls.length).toBeGreaterThanOrEqual(1)
    expect(calls[calls.length - 1]![0]).toEqual([2, 'hello'])

    b.value = 'world'
    await Promise.resolve()
    expect(calls[calls.length - 1]![0]).toEqual([2, 'world'])

    stop()
  })

  it('watches array with immediate', () => {
    const a = ref(1)
    const b = ref(2)
    const calls: unknown[][] = []

    const stop = watch(
      [a, b],
      (newVals) => {
        calls.push(newVals as unknown[])
      },
      { immediate: true },
    )

    expect(calls[0]).toEqual([1, 2])
    stop()
  })

  it('watches array of getter functions', async () => {
    const count = ref(0)
    const calls: unknown[][] = []

    const stop = watch(
      [() => count.value, () => count.value * 2],
      (newVals) => {
        calls.push(newVals as unknown[])
      },
    )

    count.value = 5
    await Promise.resolve()
    expect(calls[calls.length - 1]).toEqual([5, 10])
    stop()
  })

  it('stop disposes array watcher', () => {
    const a = ref(1)
    const b = ref(2)
    let callCount = 0

    const stop = watch([a, b], () => {
      callCount++
    })

    a.value = 10
    const countAfterChange = callCount

    stop()
    a.value = 20
    expect(callCount).toBe(countAfterChange)
  })

  it('array watch is hook-indexed inside component', () => {
    const a = ref(0)
    const b = ref(0)
    const { run } = createHookRunner(() => watch([a, b], () => {}))
    const stop = run()
    expect(run()).toBe(stop)
    stop()
  })
})

// What it gets and what it stops: `error-captured.test.ts`
describe('onErrorCaptured()', () => {
  it('is registered once, however often the body runs', async () => {
    const asked: number[] = []
    const turn = ref(0)
    const Broken = defineComponent({
      setup: () => () => {
        if (turn.value === 2) throw new Error('broken')

        return null
      },
    })
    const Page = () => {
      const run = turn.value
      onErrorCaptured(() => {
        asked.push(run)

        return false
      })

      return jsx(Broken, {})
    }
    const stop = createApp(Page).mount(document.createElement('div'))
    turn.value = 1
    await nextTick()
    turn.value = 2
    await nextTick()
    expect(asked).toEqual([0])
    stop()
  })

  it('is a no-op outside component', () => {
    // Should not throw
    expect(() => onErrorCaptured(() => true)).not.toThrow()
  })
})

describe('onRenderTracked()', () => {
  it('is callable (no-op)', () => {
    expect(() => onRenderTracked(() => {})).not.toThrow()
  })
})

describe('onRenderTriggered()', () => {
  it('is callable (no-op)', () => {
    expect(() => onRenderTriggered(() => {})).not.toThrow()
  })
})

describe('Teleport', () => {
  it('renders children into target element', () => {
    const target = document.createElement('div')
    target.id = 'teleport-target'
    document.body.appendChild(target)

    const el = container()
    const vnode = h(
      Teleport as ComponentFn,
      { to: target } as Record<string, unknown>,
      h('span', null, 'teleported'),
    )
    const unmount = mount(vnode, el)

    // Portal should have rendered children
    expect(target.textContent).toBe('teleported')
    unmount()
    target.remove()
  })

  it('renders children into target via string selector', () => {
    const target = document.createElement('div')
    target.id = 'teleport-string-target'
    document.body.appendChild(target)

    const result = Teleport({ to: '#teleport-string-target', children: 'hello' })
    // Should return a Portal VNode (not null)
    expect(result).not.toBeNull()

    target.remove()
  })

  it('renders nothing and warns when the target is not found', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(Teleport({ to: '#nonexistent-target', children: 'content' })).toBeNull()
    expect(warn.mock.calls[0]?.[0]).toContain('to="#nonexistent-target"')
    warn.mockRestore()
  })

  it('returns null when no children and no target', () => {
    const result = Teleport({ to: '#nonexistent-target' })
    expect(result).toBeNull()
  })
})

describe('KeepAlive', () => {
  it('mounts children (real runtime-dom KeepAlive wrapper)', () => {
    const el = container()
    const vnode = h(KeepAlive as ComponentFn, null, h('span', null, 'hello'))
    const unmount = mount(vnode, el)
    expect(el.textContent).toBe('hello')
    unmount()
  })

  it('keeps children mounted but hidden when active() is false', () => {
    const el = container()
    const vnode = h(
      KeepAlive as ComponentFn,
      { active: () => false } as Record<string, unknown>,
      h('span', { id: 'ka-hidden' }, 'kept'),
    )
    const unmount = mount(vnode, el)
    // Children are still in the DOM (state preserved), just CSS-hidden
    const span = el.querySelector('#ka-hidden')
    expect(span).not.toBeNull()
    expect(span!.textContent).toBe('kept')
    unmount()
  })

  it('renders a transparent wrapper VNode (not raw children)', () => {
    const vnode = KeepAlive({ children: 'x' })
    // Real KeepAlive returns a <div style="display: contents"> VNode,
    // not the bare children string the old stub returned.
    expect(typeof vnode).toBe('object')
    expect(vnode).not.toBeNull()
  })
})

describe('watchPostEffect()', () => {
  it('waits for the page the first time too', async () => {
    const count = ref(0)
    const values: number[] = []

    const stop = watchPostEffect(() => {
      values.push(count.value)
    })

    expect(values).toEqual([])
    await nextTick()
    expect(values).toEqual([0])
    count.value = 1
    expect(values).toEqual([0])
    await nextTick()
    expect(values).toEqual([0, 1])
    stop()
  })
})

describe('watchSyncEffect()', () => {
  it('works like watchEffect', () => {
    const count = ref(0)
    const values: number[] = []

    const stop = watchSyncEffect(() => {
      values.push(count.value)
    })

    count.value = 1
    expect(values).toEqual([0, 1])
    stop()
  })
})

describe('customRef()', () => {
  it('creates a ref with custom get/set', () => {
    const r = customRef((track, trigger) => {
      let value = 0
      return {
        get() {
          track()
          return value
        },
        set(v: number) {
          value = v
          trigger()
        },
      }
    })

    expect(isRef(r)).toBe(true)
    expect(r.value).toBe(0)

    r.value = 42
    expect(r.value).toBe(42)
  })

  it('customRef integrates with watchEffect', async () => {
    const r = customRef((track, trigger) => {
      let value = 'initial'
      return {
        get() {
          track()
          return value
        },
        set(v: string) {
          value = v
          trigger()
        },
      }
    })

    const values: string[] = []
    const stop = watchEffect(() => {
      values.push(r.value)
    })

    r.value = 'updated'
    await nextTick()
    expect(values).toEqual(['initial', 'updated'])
    stop()
  })

  it('customRef with debounce pattern', () => {
    let triggerFn: () => void
    const r = customRef((track, trigger) => {
      triggerFn = trigger
      let value = 0
      return {
        get() {
          track()
          return value
        },
        set(v: number) {
          value = v
          // Don't trigger immediately — simulate debounce
        },
      }
    })

    r.value = 10
    expect(r.value).toBe(10) // Value is set

    // Manually trigger
    const values: number[] = []
    const stop = watchEffect(() => {
      values.push(r.value)
    })

    triggerFn!()
    expect(values.length).toBeGreaterThanOrEqual(1)
    stop()
  })
})

describe('version', () => {
  it('is a string starting with 3', () => {
    expect(typeof version).toBe('string')
    expect(version).toMatch(/^3\./)
  })

  it('contains pyreon identifier', () => {
    expect(version).toContain('pyreon')
  })
})

describe('createApp().use()', () => {
  it('installs a plugin', () => {
    let installed = false
    const plugin = {
      install(_app: { mount: Function; use: Function; provide: Function }) {
        installed = true
      },
    }

    const Comp = () => h('div', null, 'app')
    const app = createApp(Comp)
    app.use(plugin)

    expect(installed).toBe(true)
  })

  it('returns app for chaining', () => {
    const plugin = { install() {} }
    const Comp = () => h('div', null, 'app')
    const app = createApp(Comp)
    const result = app.use(plugin)
    expect(result).toBe(app)
  })

  it('chains multiple plugins', () => {
    const installed: string[] = []
    const plugin1 = { install() { installed.push('p1') } }
    const plugin2 = { install() { installed.push('p2') } }

    const Comp = () => h('div', null, 'app')
    createApp(Comp).use(plugin1).use(plugin2)

    expect(installed).toEqual(['p1', 'p2'])
  })
})

describe('createApp().unmount()', () => {
  it('ends the app at once, and does nothing without a page', () => {
    const calls: string[] = []
    const Child = () => {
      onBeforeUnmount(() => calls.push('child goes'))
      onUnmounted(() => calls.push('child gone'))

      return jsx('i', { children: 'child' })
    }
    const App = defineComponent({
      setup() {
        onBeforeUnmount(() => calls.push(`page goes with ${el.textContent}`))
        onUnmounted(() => calls.push(`page gone, ${el.childNodes.length} left`))

        return () => jsx('p', { children: jsx(Child, {}) })
      },
    })
    const el = container()
    const app = createApp(App)
    app.unmount()
    app.mount(el)
    app.unmount()
    expect(calls).toEqual(['page goes with child', 'child goes', 'child gone', 'page gone, 0 left'])
    app.unmount()
    expect(calls).toHaveLength(4)
    el.remove()
  })
})

describe('createApp().provide()', () => {
  it('returns app for chaining', () => {
    const Comp = () => h('div', null, 'app')
    const app = createApp(Comp)
    const result = app.provide('key', 'value')
    expect(result).toBe(app)
  })

  it('provides value accessible via inject after mount', () => {
    const key = Symbol('app-provide-test')
    let injectedValue: string | undefined

    const Comp = (() => {
      injectedValue = inject(key, 'default') as string
      return h('div', null, 'app')
    }) as ComponentFn

    const el = container()
    const app = createApp(Comp)
    app.provide(key, 'provided-value')
    const unmount = app.mount(el)

    expect(injectedValue).toBe('provided-value')
    unmount()
  })

  it('chains provide and use', () => {
    let installed = false
    const plugin = { install() { installed = true } }
    const Comp = () => h('div', null, 'app')

    createApp(Comp)
      .provide('key', 'value')
      .use(plugin)

    expect(installed).toBe(true)
  })
})

describe('toValue()', () => {
  it('unwraps a ref', () => {
    const r = ref(42)
    expect(toValue(r)).toBe(42)
  })

  it('calls a getter function', () => {
    const getter = () => 'hello'
    expect(toValue(getter)).toBe('hello')
  })

  it('returns a plain value as-is', () => {
    expect(toValue(42)).toBe(42)
    expect(toValue('str')).toBe('str')
    expect(toValue(null)).toBe(null)
    expect(toValue(undefined)).toBe(undefined)
  })

  it('prefers ref over function (ref with value)', () => {
    const r = ref(99)
    expect(toValue(r)).toBe(99)
    r.value = 100
    expect(toValue(r)).toBe(100)
  })
})

describe('inject() with factory default', () => {
  it('calls factory when treatDefaultAsFactory is true', () => {
    let factoryCalls = 0
    const key = Symbol('factory-test')
    const result = inject(key, () => {
      factoryCalls++
      return 'from-factory'
    }, true)
    expect(result).toBe('from-factory')
    expect(factoryCalls).toBe(1)
  })

  it('does not call factory when treatDefaultAsFactory is false', () => {
    const key = Symbol('no-factory-test')
    const factory = () => 'from-factory'
    const result = inject(key, factory, false)
    expect(result).toBe(factory) // returns the function itself
  })

  it('does not call factory when value is provided', () => {
    const key = Symbol('provided-factory-test')
    let factoryCalls = 0

    const el = container()
    let injectedValue: unknown

    const Provider = (() => {
      provide(key, 'provided')
      const Child = (() => {
        injectedValue = inject(key, () => {
          factoryCalls++
          return 'from-factory'
        }, true)
        return h('span', null, 'child')
      }) as ComponentFn
      return h(Child, null)
    }) as ComponentFn

    const unmount = mount(h(Provider, null), el)
    expect(injectedValue).toBe('provided')
    expect(factoryCalls).toBe(0)
    unmount()
  })

  it('returns undefined when no default and no provider', () => {
    const key = Symbol('no-default-test')
    const result = inject(key)
    expect(result).toBeUndefined()
  })
})

describe('shallowReadonly()', () => {
  it('prevents mutation on top-level properties', () => {
    const ro = shallowReadonly({ x: 1, nested: { y: 2 } })
    expect(ro.x).toBe(1)
    expect(() => {
      ;(ro as { x: number }).x = 2
    }).toThrow('readonly')
  })

  it('allows mutation on nested objects', () => {
    const ro = shallowReadonly({ nested: { y: 2 } })
    // Nested objects are NOT wrapped — mutation is allowed
    expect(() => {
      ;(ro.nested as { y: number }).y = 99
    }).not.toThrow()
    expect(ro.nested.y).toBe(99)
  })

  it('prevents delete on top-level', () => {
    const ro = shallowReadonly({ x: 1 }) as Record<string, unknown>
    expect(() => {
      delete ro.x
    }).toThrow('Cannot delete')
  })

  it('reports isReadonly', () => {
    const ro = shallowReadonly({ x: 1 })
    expect(isReadonly(ro)).toBe(true)
  })

  it('nested does NOT report isReadonly (shallow)', () => {
    const ro = shallowReadonly({ nested: { x: 1 } })
    expect(isReadonly(ro.nested)).toBe(false)
  })
})

describe('defineComponent() with setup context', () => {
  it('passes SetupContext with emit to setup', () => {
    let emittedArgs: unknown[] = []
    const Comp = defineComponent({
      setup(_props, { emit }) {
        emit('click', 'arg1', 'arg2')
        return () => h('div', null, 'test')
      },
    })

    const el = container()
    const unmount = mount(
      h(Comp as ComponentFn, {
        onClick: (...args: unknown[]) => {
          emittedArgs = args
        },
      }),
      el,
    )

    expect(emittedArgs).toEqual(['arg1', 'arg2'])
    unmount()
  })

  it('accepts name option', () => {
    const Comp = defineComponent({
      name: 'MyComponent',
      setup() {
        return () => h('div', null, 'named')
      },
    })

    expect(Comp.name).toBe('MyComponent')
  })

  it('accepts props option (for documentation)', () => {
    const Comp = defineComponent({
      props: {
        title: { type: String, required: true },
      },
      setup(props) {
        return () => h('div', null, (props as Record<string, unknown>).title as string)
      },
    })

    const el = container()
    const unmount = mount(h(Comp as ComponentFn, { title: 'Hello' }), el)
    expect(el.textContent).toBe('Hello')
    unmount()
  })

  it('still accepts function shorthand', () => {
    const Comp = defineComponent((props: { msg: string }) => {
      return h('span', null, props.msg)
    })

    const el = container()
    const unmount = mount(h(Comp as ComponentFn, { msg: 'hi' }), el)
    expect(el.textContent).toBe('hi')
    unmount()
  })
})

describe('template ref with Vue ref', () => {
  it('converts Vue ref to callback ref for DOM elements', async () => {
    const { jsx: jsxFn } = await import('../jsx-runtime')
    const elRef = ref<HTMLDivElement | null>(null)

    // Simulate JSX runtime creating a DOM element with a Vue ref
    const vnode = jsxFn('div', { ref: elRef, children: 'hello' })

    // The ref prop should have been converted to a callback function
    expect(typeof vnode.props.ref).toBe('function')

    // Calling the callback ref should set the Vue ref's value
    const div = document.createElement('div')
    ;(vnode.props.ref as (el: Element | null) => void)(div)
    expect(elRef.value).toBe(div)

    // Null on unmount
    ;(vnode.props.ref as (el: Element | null) => void)(null)
    expect(elRef.value).toBeNull()
  })

  it('calls a callback ref with the element, and with null on unmount', async () => {
    const { jsx: jsxFn } = await import('../jsx-runtime')
    const calls: (Element | null)[] = []
    const vnode = jsxFn('div', { ref: (el: Element | null) => calls.push(el), children: 'hello' })

    const target = document.createElement('main')
    const unmount = mount(vnode, target)
    const div = target.querySelector('div')
    expect(calls).toEqual([div])

    unmount()
    expect(calls).toEqual([div, null])
  })

  it('does not convert refs on component types', async () => {
    const { jsx: jsxFn } = await import('../jsx-runtime')
    const elRef = ref<unknown>(null)
    const MyComp = () => h('div', null, 'comp')

    const vnode = jsxFn(MyComp, { ref: elRef, children: 'hello' })

    // Component refs should NOT be converted (they go through wrapCompatComponent)
    // The ref should be on the component props
    expect(vnode.props).toBeDefined()
  })
})

describe('watch() flush option', () => {
  it('accepts flush option without error', async () => {
    const count = ref(0)
    const values: number[] = []

    const stop = watch(count, (v) => {
      values.push(v)
    }, { flush: 'post' })

    count.value = 1
    await Promise.resolve()
    expect(values).toContain(1)
    stop()
  })

  it('accepts flush sync option', () => {
    const count = ref(0)
    const stop = watch(count, () => {}, { flush: 'sync' })
    stop()
  })
})

describe('customRef() trigger forces update', () => {
  it('trigger causes watchEffect to re-run even without value change', async () => {
    let triggerFn: () => void
    const r = customRef((track, trigger) => {
      triggerFn = trigger
      const fixedValue = 'constant'
      return {
        get() {
          track()
          return fixedValue
        },
        set() {
          // no-op — value never changes
        },
      }
    })

    const values: string[] = []
    const stop = watchEffect(() => {
      values.push(r.value)
    })

    expect(values).toEqual(['constant'])

    // Trigger without changing value
    triggerFn!()
    await nextTick()
    expect(values).toEqual(['constant', 'constant'])

    stop()
  })
})

describe('type exports', () => {
  it('exports version as string', () => {
    expect(typeof version).toBe('string')
  })

  // Type-level tests — these just verify the exports exist and are importable.
  // The actual type checking happens via `tsc --noEmit`.
  it('type exports are importable', async () => {
    const mod = await import('../index')
    // Verify runtime exports exist
    expect(mod.version).toBeDefined()
    expect(mod.isReactive).toBeDefined()
    expect(mod.isReadonly).toBeDefined()
    expect(mod.isProxy).toBeDefined()
    expect(mod.markRaw).toBeDefined()
    expect(mod.effectScope).toBeDefined()
    expect(mod.getCurrentScope).toBeDefined()
    expect(mod.onScopeDispose).toBeDefined()
    expect(mod.onErrorCaptured).toBeDefined()
    expect(mod.onRenderTracked).toBeDefined()
    expect(mod.onRenderTriggered).toBeDefined()
    expect(mod.Teleport).toBeDefined()
    expect(mod.KeepAlive).toBeDefined()
    expect(mod.watchPostEffect).toBeDefined()
    expect(mod.watchSyncEffect).toBeDefined()
    expect(mod.customRef).toBeDefined()
    expect(mod.toValue).toBeDefined()
    expect(mod.shallowReadonly).toBeDefined()
    expect(mod.defineAsyncComponent).toBeDefined()
  })
})

// ─── watchEffect onCleanup ──────────────────────────────────────────────────

describe('watchEffect onCleanup', () => {
  it('passes onCleanup to the callback', async () => {
    let cleaned = false
    const r = ref(1)
    const stop = watchEffect((onCleanup) => {
      void r.value // track
      onCleanup(() => {
        cleaned = true
      })
    })
    expect(cleaned).toBe(false)
    r.value = 2 // triggers re-run → cleanup called before re-execution
    await nextTick()
    expect(cleaned).toBe(true)
    stop()
  })

  it('runs cleanup on stop', () => {
    let cleaned = false
    const stop = watchEffect((onCleanup) => {
      onCleanup(() => {
        cleaned = true
      })
    })
    expect(cleaned).toBe(false)
    stop()
    expect(cleaned).toBe(true)
  })

  it('runs previous cleanup before re-execution', async () => {
    const events: string[] = []
    const r = ref(0)
    const stop = watchEffect((onCleanup) => {
      const val = r.value
      events.push(`run:${val}`)
      onCleanup(() => events.push(`cleanup:${val}`))
    })
    expect(events).toEqual(['run:0'])
    r.value = 1
    await nextTick()
    expect(events).toEqual(['run:0', 'cleanup:0', 'run:1'])
    r.value = 2
    await nextTick()
    expect(events).toEqual(['run:0', 'cleanup:0', 'run:1', 'cleanup:1', 'run:2'])
    stop()
    // stop should also run the last cleanup
    expect(events).toEqual(['run:0', 'cleanup:0', 'run:1', 'cleanup:1', 'run:2', 'cleanup:2'])
  })

  it('works without onCleanup being called', async () => {
    const r = ref(0)
    const values: number[] = []
    const stop = watchEffect(() => {
      values.push(r.value)
    })
    r.value = 1
    await nextTick()
    expect(values).toEqual([0, 1])
    stop()
  })

  it('works inside hook context', async () => {
    let cleaned = false
    const r = ref(0)
    const { run, end } = createHookRunner(() => {
      watchEffect((onCleanup) => {
        void r.value
        onCleanup(() => {
          cleaned = true
        })
      })
    })
    run()
    expect(cleaned).toBe(false)
    r.value = 1
    await nextTick()
    expect(cleaned).toBe(true)
    cleaned = false
    end()
    expect(cleaned).toBe(true)
  })
})

// ─── watchPostEffect / watchSyncEffect onCleanup ────────────────────────────

describe('watchPostEffect onCleanup', () => {
  it('passes onCleanup to the callback', async () => {
    let cleaned = false
    const r = ref(0)
    const stop = watchPostEffect((onCleanup) => {
      void r.value
      onCleanup(() => {
        cleaned = true
      })
    })
    await nextTick()
    r.value = 1
    await nextTick()
    expect(cleaned).toBe(true)
    stop()
  })
})

describe('watchSyncEffect onCleanup', () => {
  it('passes onCleanup to the callback', () => {
    let cleaned = false
    const r = ref(0)
    const stop = watchSyncEffect((onCleanup) => {
      void r.value
      onCleanup(() => {
        cleaned = true
      })
    })
    r.value = 1
    expect(cleaned).toBe(true)
    stop()
  })
})

// ─── watch onCleanup (3rd parameter) ────────────────────────────────────────

describe('watch onCleanup', () => {
  it('passes onCleanup as 3rd argument to callback', async () => {
    let cleaned = false
    const r = ref(0)
    const stop = watch(r, (_newVal, _oldVal, onCleanup) => {
      onCleanup(() => {
        cleaned = true
      })
    })
    r.value = 1
    await Promise.resolve()
    expect(cleaned).toBe(false) // first cb, no previous cleanup
    r.value = 2 // second change → cleanup from first callback runs
    await Promise.resolve()
    expect(cleaned).toBe(true)
    stop()
  })

  it('runs cleanup on stop (watch)', async () => {
    let cleaned = false
    const r = ref(0)
    const stop = watch(r, (_newVal, _oldVal, onCleanup) => {
      onCleanup(() => {
        cleaned = true
      })
    })
    r.value = 1 // trigger first callback
    await Promise.resolve()
    expect(cleaned).toBe(false)
    stop()
    expect(cleaned).toBe(true)
  })

  it('passes onCleanup to array watch callback', async () => {
    let cleaned = false
    const a = ref(0)
    const b = ref(0)
    const stop = watch([a, b] as const, (_newVals, _oldVals, onCleanup) => {
      onCleanup(() => {
        cleaned = true
      })
    })
    a.value = 1
    await Promise.resolve()
    expect(cleaned).toBe(false)
    b.value = 1 // second change → cleanup from first callback
    await Promise.resolve()
    expect(cleaned).toBe(true)
    stop()
  })
})

// ─── defineAsyncComponent ───────────────────────────────────────────────────

describe('defineAsyncComponent', () => {
  it('loads component from loader', async () => {
    const MyComp: ComponentFn = () => 'loaded'
    const AsyncComp = defineAsyncComponent(async () => ({
      default: MyComp,
    }))
    expect(AsyncComp.__loading()).toBe(true)
    await new Promise((r) => setTimeout(r, 10))
    expect(AsyncComp.__loading()).toBe(false)
  })

  it('renders nothing while loading (no loadingComponent)', () => {
    const AsyncComp = defineAsyncComponent(
      () => new Promise<{ default: ComponentFn }>(() => {}), // never resolves
    )
    const c = document.createElement('div')
    const dispose = mount(h(AsyncComp, {}), c)
    expect(c.textContent).toBe('')
    dispose()
  })

  it('throws error on load failure', async () => {
    const AsyncComp = defineAsyncComponent(async () => {
      throw new Error('load failed')
    })
    // Trigger loading
    AsyncComp.__loading()
    await new Promise((r) => setTimeout(r, 10))
    expect(() => AsyncComp({})).toThrow('load failed')
  })

  it('accepts options object form', async () => {
    const MyComp: ComponentFn = () => 'options-loaded'
    const AsyncComp = defineAsyncComponent({
      loader: async () => ({ default: MyComp }),
    })
    expect(AsyncComp.__loading()).toBe(true)
    await new Promise((r) => setTimeout(r, 10))
    expect(AsyncComp.__loading()).toBe(false)
  })
})

// ─── defineComponent slots ──────────────────────────────────────────────────

describe('defineComponent slots', () => {
  it('setup receives slots.default from children', () => {
    let capturedSlots: Record<string, (() => unknown) | undefined> = {}
    const Comp = defineComponent({
      setup(_props, ctx) {
        capturedSlots = ctx.slots as Record<string, (() => unknown) | undefined>
        return () => h('div', null, 'test')
      },
    })

    const el = container()
    const vnode = h(Comp as ComponentFn, null, 'child content')
    const unmount = mount(vnode, el)

    expect(typeof capturedSlots.default).toBe('function')
    expect(capturedSlots.default!()).toBe('child content')
    unmount()
  })

  it('slots.default is undefined when no children', () => {
    let capturedSlots: Record<string, (() => unknown) | undefined> = {}
    const Comp = defineComponent({
      setup(_props, ctx) {
        capturedSlots = ctx.slots as Record<string, (() => unknown) | undefined>
        return () => h('div', null, 'test')
      },
    })

    const el = container()
    const unmount = mount(h(Comp as ComponentFn, null), el)

    expect(capturedSlots.default).toBeUndefined()
    unmount()
  })
})

// ─── Transition ─────────────────────────────────────────────────────────────

describe('Transition', () => {
  it('renders its child when show() is true', () => {
    const el = container()
    const vnode = h(
      Transition as ComponentFn,
      { name: 'fade', show: () => true } as Record<string, unknown>,
      h('div', { class: 'modal' }, 'content'),
    )
    const unmount = mount(vnode, el)
    expect(el.textContent).toBe('content')
    expect(el.querySelector('.modal')).not.toBeNull()
    unmount()
  })

  it('defaults show() to always-true when omitted', () => {
    const el = container()
    const vnode = h(
      Transition as ComponentFn,
      { name: 'fade' } as Record<string, unknown>,
      h('div', null, 'always'),
    )
    const unmount = mount(vnode, el)
    expect(el.textContent).toBe('always')
    unmount()
  })

  it('maps Vue enterFromClass → Pyreon enterFrom (renders the child)', () => {
    // Pyreon's Transition injects a ref into the child element to drive
    // class application; the Vue class-name props are forwarded as the
    // Pyreon-named overrides. Mount end-to-end to prove the mapping holds.
    const el = container()
    const vnode = h(
      Transition as ComponentFn,
      {
        show: () => true,
        enterFromClass: 'my-enter-from',
        enterActiveClass: 'my-enter-active',
      } as Record<string, unknown>,
      h('div', { class: 'mapped' }, 'x'),
    )
    const unmount = mount(vnode, el)
    expect(el.querySelector('.mapped')).not.toBeNull()
    expect(el.textContent).toBe('x')
    unmount()
  })

  it('passes lifecycle callbacks through', () => {
    // Smoke: building the VNode with hooks must not throw.
    const result = Transition({
      show: () => true,
      onBeforeEnter: () => {},
      onAfterEnter: () => {},
      onBeforeLeave: () => {},
      onAfterLeave: () => {},
      children: h('div', null, 'y'),
    })
    expect(result).not.toBeNull()
  })
})

// ─── TransitionGroup ────────────────────────────────────────────────────────

describe('TransitionGroup', () => {
  it('renders a keyed list', () => {
    const el = container()
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const vnode = h(TransitionGroup as ComponentFn, {
      tag: 'ul',
      name: 'list',
      items: () => items,
      by: (it: { id: number }) => it.id,
      render: (it: { id: number }) => h('li', { class: 'item' }, String(it.id)),
    } as Record<string, unknown>)
    const unmount = mount(vnode, el)
    const lis = el.querySelectorAll('li.item')
    expect(lis.length).toBe(3)
    expect(el.textContent).toBe('123')
    expect(el.querySelector('ul')).not.toBeNull()
    unmount()
  })

  it('maps Vue moveClass → Pyreon moveClass (returns a VNode)', () => {
    const result = TransitionGroup({
      items: () => [{ id: 1 }],
      by: (it: { id: number }) => it.id,
      render: (it: { id: number }) => h('div', null, String(it.id)),
      moveClass: 'my-move',
      enterFromClass: 'ef',
    })
    expect(result).not.toBeNull()
    expect(typeof result).toBe('object')
  })
})

// ─── Suspense ───────────────────────────────────────────────────────────────

describe('Suspense', () => {
  it('renders children synchronously when no async child', () => {
    const el = container()
    const vnode = h(
      Suspense as ComponentFn,
      { fallback: h('div', null, 'loading') } as Record<string, unknown>,
      h('div', { class: 'page' }, 'ready'),
    )
    const unmount = mount(vnode, el)
    expect(el.textContent).toBe('ready')
    unmount()
  })

  it('shows fallback while a defineAsyncComponent child loads', async () => {
    let resolveLoader: (m: { default: ComponentFn }) => void = () => {}
    const Async = defineAsyncComponent(
      () =>
        new Promise<{ default: ComponentFn }>((res) => {
          resolveLoader = res
        }),
    )
    const el = container()
    const vnode = h(
      Suspense as ComponentFn,
      { fallback: h('div', { id: 'fb' }, 'loading…') } as Record<string, unknown>,
      h(Async as ComponentFn, null),
    )
    const unmount = mount(vnode, el)
    // Initially: fallback visible
    expect(el.textContent).toContain('loading…')

    resolveLoader({ default: (() => h('div', { id: 'loaded' }, 'done')) as ComponentFn })
    await new Promise((r) => setTimeout(r, 20))

    expect(el.querySelector('#loaded')).not.toBeNull()
    expect(el.textContent).toContain('done')
    unmount()
  })

  it('defaults fallback to null when omitted', () => {
    const result = Suspense({ children: h('div', null, 'x') })
    expect(result).not.toBeNull()
  })
})

// ─── getCurrentInstance ─────────────────────────────────────────────────────

describe('getCurrentInstance()', () => {
  it('returns null outside a component', () => {
    expect(getCurrentInstance()).toBeNull()
  })

  it('returns a stable instance with uid/proxy/slots/attrs inside a component', async () => {
    let inst1: ReturnType<typeof getCurrentInstance> = null
    let inst2: ReturnType<typeof getCurrentInstance> = null
    let renderCount = 0
    let r: { value: number } | null = null

    // Use jsx() so the component is wrapped → hook context + _props active
    // (this is how real vue-compat apps run via the vite plugin).
    const Comp = () => {
      const i = getCurrentInstance()
      if (renderCount === 0) inst1 = i
      else inst2 = i
      renderCount++
      // The render reads it, so a write asks for another one.
      r = ref(0)
      return jsx('div', { children: `c${r.value}` })
    }

    const el = container()
    const unmount = mount(jsx(Comp, { children: 'kid' }), el)

    expect(inst1).not.toBeNull()
    expect(typeof inst1!.uid).toBe('number')
    expect(typeof inst1!.proxy).toBe('object')
    expect(inst1!.isMounted).toBe(true)
    // attrs mirrors props (children present)
    expect(typeof inst1!.attrs).toBe('object')
    // slots.default derived from children
    expect(typeof inst1!.slots.default).toBe('function')
    expect(inst1!.slots.default!()).toBe('kid')

    // The same instance in the next render
    expect(renderCount).toBe(1) // one render at mount
    r!.value = 1
    await new Promise((res) => setTimeout(res, 30))
    expect(renderCount).toBe(2)
    expect(inst2).toBe(inst1)
    unmount()
  })

  it('instance.emit(event, ...args) invokes the matching on{Event} prop handler', () => {
    const calls: unknown[][] = []
    const Comp = () => {
      const inst = getCurrentInstance()
      inst!.emit('save', 42, 'x')
      return jsx('div', { children: 'c' })
    }
    const el = container()
    const unmount = mount(
      jsx(Comp, { onSave: (...a: unknown[]) => calls.push(a) }),
      el,
    )
    // emit is called from the render body, which the compat wrapper may run
    // more than once — assert the handler was invoked with the right args
    // (not an exact call count, which is render-cadence coupled).
    expect(calls.length).toBeGreaterThanOrEqual(1)
    expect(calls[0]).toEqual([42, 'x'])
    unmount()
  })

  it('instance.attrs excludes declared props under defineComponent({ props })', () => {
    let attrs: Record<string, unknown> = {}
    const Comp = defineComponent({
      props: { id: {} },
      setup() {
        attrs = getCurrentInstance()!.attrs
        return () => jsx('div', { children: 'a' })
      },
    })
    const el = container()
    const unmount = mount(
      jsx(Comp as never, { id: 'declared', role: 'dialog' }),
      el,
    )
    expect('id' in attrs).toBe(false)
    expect(attrs.role).toBe('dialog')
    unmount()
  })
})

// ─── useSlots / useAttrs ────────────────────────────────────────────────────

describe('useSlots()', () => {
  it('returns {} outside a component', () => {
    expect(useSlots()).toEqual({})
  })

  it('exposes default slot derived from children', () => {
    let slots: Record<string, (() => unknown) | undefined> = {}
    const Comp = () => {
      slots = useSlots()
      return jsx('div', { children: 'wrap' })
    }
    const el = container()
    const unmount = mount(jsx(Comp, { children: 'slotted' }), el)
    expect(typeof slots.default).toBe('function')
    expect(slots.default!()).toBe('slotted')
    unmount()
  })

  it('returns {} when component has no children', () => {
    let slots: Record<string, (() => unknown) | undefined> = { default: () => 'x' }
    const Comp = () => {
      slots = useSlots()
      return jsx('div', { children: 'no-kids' })
    }
    const el = container()
    const unmount = mount(jsx(Comp, {}), el)
    expect(slots).toEqual({})
    unmount()
  })
})

describe('useAttrs()', () => {
  it('returns {} outside a component', () => {
    expect(useAttrs()).toEqual({})
  })

  it('returns the full props object (no declared/fallthrough split)', () => {
    let attrs: Record<string, unknown> = {}
    const Comp = () => {
      attrs = useAttrs()
      return jsx('div', { children: 'a' })
    }
    const el = container()
    const unmount = mount(jsx(Comp, { 'data-x': 'y', title: 'hi' }), el)
    expect(attrs['data-x']).toBe('y')
    expect(attrs.title).toBe('hi')
    unmount()
  })

  it('excludes declared props (Vue fallthrough split) when defineComponent({ props })', () => {
    let attrs: Record<string, unknown> = {}
    const Comp = defineComponent({
      props: { msg: {}, count: {} },
      setup() {
        attrs = useAttrs()
        return () => jsx('div', { children: 'a' })
      },
    })
    const el = container()
    const unmount = mount(
      jsx(Comp as never, {
        msg: 'declared',
        count: 1,
        'data-x': 'y',
        onClick: () => {},
        children: 'kid',
      }),
      el,
    )
    // declared props + the internal children payload are NOT in attrs
    expect('msg' in attrs).toBe(false)
    expect('count' in attrs).toBe(false)
    expect('children' in attrs).toBe(false)
    // genuine fallthrough attrs ARE present
    expect(attrs['data-x']).toBe('y')
    expect(typeof attrs.onClick).toBe('function')
    unmount()
  })
})

// ─── new exports importable ─────────────────────────────────────────────────

describe('new API exports', () => {
  it('are all defined on the module', async () => {
    const mod = await import('../index')
    expect(mod.Transition).toBeDefined()
    expect(mod.TransitionGroup).toBeDefined()
    expect(mod.Suspense).toBeDefined()
    expect(mod.getCurrentInstance).toBeDefined()
    expect(mod.useSlots).toBeDefined()
    expect(mod.useAttrs).toBeDefined()
    expect(mod.KeepAlive).toBeDefined()
  })
})
