import type { ComponentFn } from '@pyreon/core'
import { createContext, h, nativeCompat, provide, useContext } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { describe, expect, it, vi } from 'vitest'
import { onMounted, onUnmounted, ref } from '../index'
import { jsx } from '../jsx-runtime'

// Coverage gap closed in PR #323. Exercises the Vue-compat wrapper
// (`wrapCompatComponent`) end-to-end: JSX → mount → lifecycle hooks
// → unmount cleanup. Pins the wrapper's setup-and-teardown contract;
// fine-grained reactivity behavior is covered by the broader
// vue-compat.test.ts integration suite.

function container(): HTMLElement {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

const tick = () => new Promise<void>((r) => queueMicrotask(() => r()))

describe('vue-compat — wrapCompatComponent (jsx-runtime)', () => {
  it('caches the wrapper per source-fn identity (same wrapper on repeat jsx calls)', () => {
    const Comp = () => jsx('div', { children: 'hi' })
    const a = jsx(Comp, {})
    const b = jsx(Comp, {})
    // Both vnodes should reference the same wrapped component (the
    // _wrapperCache WeakMap reuses by source-fn identity)
    expect(a.type).toBe(b.type)
  })

  it('produces distinct wrappers for distinct source functions', () => {
    const A = () => jsx('div', { children: 'a' })
    const B = () => jsx('div', { children: 'b' })
    expect(jsx(A, {}).type).not.toBe(jsx(B, {}).type)
  })

  it('mounts a Vue-style component and renders into the container', () => {
    const Comp = () => jsx('div', { children: 'mounted-via-vue-compat' })
    const c = container()
    mount(jsx(Comp, {}), c)
    expect(c.textContent).toContain('mounted-via-vue-compat')
  })

  it('runs onMounted callback after first render', async () => {
    const mountedSpy = vi.fn()
    const Comp = () => {
      onMounted(mountedSpy)
      return jsx('div', { children: 'hi' })
    }

    const c = container()
    mount(jsx(Comp, {}), c)
    await tick()
    await tick()
    expect(mountedSpy).toHaveBeenCalledTimes(1)
  })

  it('runs onUnmounted callback after disposal', async () => {
    const unmountedSpy = vi.fn()
    const Comp = () => {
      onUnmounted(unmountedSpy)
      return jsx('div', { children: 'hi' })
    }

    const c = container()
    const dispose = mount(jsx(Comp, {}), c)
    await tick()
    expect(unmountedSpy).not.toHaveBeenCalled()

    dispose()
    expect(unmountedSpy).toHaveBeenCalledTimes(1)
  })

  it('handles components with children prop (passes children through to wrapped fn)', () => {
    const Wrapper = (props: { children?: string }) =>
      jsx('section', { children: props.children ?? '' })
    const c = container()
    mount(jsx(Wrapper, { children: 'inner' }), c)
    expect(c.textContent).toContain('inner')
  })

  it('handles components with no props', () => {
    const Comp = () => jsx('div', { children: 'noprops' })
    const c = container()
    mount(jsx(Comp, {}), c)
    expect(c.textContent).toContain('noprops')
  })

  it('skips wrapping for components marked via nativeCompat() (Vue-side parity with React/Preact/Solid compat)', () => {
    // Pre-PR-2 vue-compat's jsx() had no NATIVE marker check — even marked
    // components got wrapCompatComponent applied, which broke Pyreon framework
    // components composed inside Vue-style code (their `provide()` /
    // `onMount()` calls fired outside Pyreon's setup frame). PR 2 added the
    // missing check at the same site as react/preact/solid compat.
    //
    // Bisect-verified: removing the `if (isNativeCompat(type))` branch from
    // jsx-runtime.ts puts vue-compat back in the broken state — this test
    // fails because the wrapped component's identity no longer matches the
    // native source fn.
    const Native = () => jsx('div', { children: 'native' })
    nativeCompat(Native)
    const vnode = jsx(Native, {})
    // Marker hit: jsx() routes through h() directly with the SOURCE fn,
    // never through wrapCompatComponent. So vnode.type === Native.
    expect(vnode.type).toBe(Native)
  })

  it('jsx() wraps UNMARKED components (control — bypass is selective)', () => {
    // Sibling assertion to "skips wrapping for marked components": proves the
    // marker check is selective (only marked components bypass), not blanket.
    // Without this, a regression that accidentally wraps EVERYTHING would
    // still pass the "marked component" test as a coincidence.
    const Unmarked = () => jsx('div', { children: 'wrapped' })
    const vnode = jsx(Unmarked, {})
    // Wrapper: vnode.type is the cached wrapCompatComponent, NOT the source fn.
    expect(vnode.type).not.toBe(Unmarked)
    expect(typeof vnode.type).toBe('function')
  })

  it('marked Provider mounts cleanly through compat-mode jsx() — provide() reaches descendants', () => {
    // PR 5 mount-integration smoke (parity with react/preact/solid-compat
    // suites). Sanity check that a marked Provider mounts cleanly through
    // compat-mode jsx() and its `provide()` reaches the descendant Consumer.
    //
    // Note: this assertion is NOT bisect-load-bearing for the marker check
    // itself. Synchronous mount preserves provide() context even WITH the
    // wrapper (provide() pushes onto the global context stack regardless),
    // so removing `nativeCompat(Provider)` here won't fail this test. The
    // genuine multi-render-cycle bug PR #425 prevents (signal change re-fires
    // the wrapper's accessor → provide() in re-run lands in stale stack) is
    // covered by PR #427's e2e gate against real router state.
    //
    // The bisect-load-bearing assertion is the bypass-identity test above
    // (`vnode.type === Native`) — that one fails when the marker check is
    // removed from `jsx-runtime.ts`.
    const Ctx = createContext<string>('default')

    const Provider: ComponentFn = (props) => {
      provide(Ctx, props.value as string)
      return props.children as never
    }
    nativeCompat(Provider)

    const Consumer: ComponentFn = () => {
      const value = useContext(Ctx)
      return h('span', { 'data-value': value }, value)
    }
    nativeCompat(Consumer)

    const el = container()
    mount(jsx(Provider, { value: 'native', children: jsx(Consumer, {}) }), el)

    const span = el.querySelector('span')
    expect(span?.getAttribute('data-value')).toBe('native')
    expect(span?.textContent).toBe('native')
  })

  it.each<[string, (count: () => number) => unknown, string]>([
    ['without parameters', (count) => () => `of ${count()}`, 'of'],
    ['with one', (count) => (at: { size: number }) => `${at.size} of ${count()}`, '3 of'],
    ['with two', (count) => (at: { size: number }, step: number) => `${at.size + step} of ${count()}`, '4 of'],
  ])('a component of Pyreon sees how many parameters its function child has: %s', async (_name, child, text) => {
    // `<Overlay>` of @pyreon/elements: a function without parameters is a value, any other is called with what it needs.
    const Slot: ComponentFn = (props) => {
      const give = props.children as unknown as (...args: unknown[]) => never

      return h('p', null, () => (give.length ? give({ size: 3 }, 1) : give()))
    }
    nativeCompat(Slot)
    const count = ref(1)
    const App = () => jsx(Slot, { children: child(() => count.value) as never })
    const el = container()
    const stop = mount(jsx(App, {}), el)
    expect(el.textContent).toBe(`${text} 1`)
    count.value = 2
    await tick()
    await tick()
    expect(el.textContent).toBe(`${text} 2`)
    stop()
  })
})
