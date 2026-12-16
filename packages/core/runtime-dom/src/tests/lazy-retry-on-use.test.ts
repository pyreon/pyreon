/**
 * #5194 — `lazy()` through the real renderer.
 *
 *  - A failed load is RETRIED when the component renders again, so an
 *    `<ErrorBoundary>`'s `reset()` recovers once the chunk is reachable. It used
 *    to keep the first rejection forever: every later render threw it.
 *  - The chunk is requested on FIRST USE, not when `lazy()` is called, so a
 *    lazy that never renders downloads nothing.
 */
import { type ComponentFn, ErrorBoundary, h, lazy, Show, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'

let container: HTMLElement
let unmount: () => void = () => {}
let errorSpy: { mockRestore: () => void }

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  unmount()
  unmount = () => {}
  container.remove()
  errorSpy.mockRestore()
})

const tick = () => new Promise((r) => setTimeout(r, 0))

/** A loader that rejects its first `failures` calls, then loads `<p id="ok">`. */
function flaky(failures: number) {
  const calls = { n: 0 }
  const load = (): Promise<{ default: ComponentFn }> => {
    calls.n++
    return calls.n <= failures
      ? Promise.reject(new Error(`offline ${calls.n}`))
      : Promise.resolve({ default: () => h('p', { id: 'ok' }, 'loaded') })
  }

  return { calls, load }
}

function withBoundary(child: () => unknown) {
  let reset: () => void = () => {}
  const vnode = h(ErrorBoundary, {
    fallback: (err: unknown, r: () => void) => {
      reset = r
      return h('p', { id: 'caught' }, String(err))
    },
    children: child,
  })

  return { vnode, reset: () => reset() }
}

describe('lazy() — a failed load is retried on the next render (#5194)', () => {
  it('ErrorBoundary reset() loads the chunk again', async () => {
    const { calls, load } = flaky(1)
    const Page = lazy(load)
    const b = withBoundary(() => h(Page, null))
    unmount = mount(b.vnode, container)
    await tick()
    expect(container.querySelector('#caught')?.textContent).toBe('Error: offline 1')
    b.reset()
    await tick()
    expect(container.querySelector('#ok')?.textContent).toBe('loaded')
    expect(container.querySelector('#caught')).toBeNull()
    expect(calls.n).toBe(2)
  })

  it('inside a <Suspense>: reset() shows the fallback while the retry loads, then the chunk', async () => {
    const { calls, load } = flaky(1)
    const Page = lazy(load)
    const b = withBoundary(() => h(Suspense, { fallback: h('i', { id: 'fb' }, 'wait') }, h(Page, null)))
    unmount = mount(b.vnode, container)
    await tick()
    expect(container.querySelector('#caught')).not.toBeNull()
    b.reset()
    expect(container.querySelector('#fb')).not.toBeNull()
    await tick()
    expect(container.querySelector('#ok')?.textContent).toBe('loaded')
    expect(calls.n).toBe(2)
  })

  it('a retry that fails again goes back to the boundary, and the next reset() tries once more', async () => {
    const { calls, load } = flaky(2)
    const Page = lazy(load)
    const b = withBoundary(() => h(Page, null))
    unmount = mount(b.vnode, container)
    await tick()
    b.reset()
    await tick()
    expect(container.querySelector('#caught')?.textContent).toBe('Error: offline 2')
    b.reset()
    await tick()
    expect(container.querySelector('#ok')).not.toBeNull()
    expect(calls.n).toBe(3)
  })
})

describe('lazy() — the chunk is requested on first use (#5194)', () => {
  it('a lazy that never renders loads nothing; rendering it loads it once', async () => {
    const { calls, load } = flaky(0)
    const Table = lazy(load)
    const show = signal(false)
    unmount = mount(h('div', null, h(Show, { when: () => show() }, () => h(Table, null))), container)
    await tick()
    expect(calls.n).toBe(0)
    show.set(true)
    await tick()
    expect(container.querySelector('#ok')).not.toBeNull()
    show.set(false)
    show.set(true)
    await tick()
    expect(calls.n).toBe(1)
  })

  it('a <Suspense> whose direct child is the lazy shows its fallback and starts the load', async () => {
    const { calls, load } = flaky(0)
    const Page = lazy(load)
    unmount = mount(h(Suspense, { fallback: h('i', { id: 'fb' }, 'wait') }, h(Page, null)), container)
    expect(container.querySelector('#fb')).not.toBeNull()
    expect(calls.n).toBe(1)
    await tick()
    expect(container.querySelector('#ok')).not.toBeNull()
  })
})

describe('lazy() — a retry that fails with the SAME error object still reports it', () => {
  // A chunk whose top-level code throws re-imports to the same error object.
  const sameError = () => {
    const err = new Error('chunk init failed')
    const calls = { n: 0 }
    const load = (): Promise<{ default: ComponentFn }> => {
      calls.n++
      return Promise.reject(err)
    }

    return { calls, err, load }
  }

  it('ErrorBoundary reset() shows the error again instead of a blank page', async () => {
    const { calls, err, load } = sameError()
    const Page = lazy(load)
    let seen: unknown = null
    let reset: () => void = () => {}
    unmount = mount(
      h(ErrorBoundary, {
        fallback: (e: unknown, r: () => void) => {
          seen = e
          reset = r
          return h('p', { id: 'caught' }, String(e))
        },
        children: () => h(Page, null),
      }),
      container,
    )
    await tick()
    expect(container.querySelector('#caught')).not.toBeNull()
    seen = null
    reset()
    await tick()
    expect(calls.n).toBe(2)
    expect(container.querySelector('#caught')?.textContent).toBe('Error: chunk init failed')
    expect(seen).toBe(err)
  })

  it('inside a <Suspense>: the fallback ends and the error reaches the boundary again', async () => {
    const { calls, err, load } = sameError()
    const Page = lazy(load)
    let seen: unknown = null
    let reset: () => void = () => {}
    unmount = mount(
      h(ErrorBoundary, {
        fallback: (e: unknown, r: () => void) => {
          seen = e
          reset = r
          return h('p', { id: 'caught' }, String(e))
        },
        children: () => h(Suspense, { fallback: h('i', { id: 'fb' }, 'wait') }, h(Page, null)),
      }),
      container,
    )
    await tick()
    expect(container.querySelector('#caught')).not.toBeNull()
    seen = null
    reset()
    expect(container.querySelector('#fb')).not.toBeNull()
    await tick()
    expect(calls.n).toBe(2)
    expect(container.querySelector('#fb')).toBeNull()
    expect(container.querySelector('#caught')?.textContent).toBe('Error: chunk init failed')
    expect(seen).toBe(err)
  })
})
