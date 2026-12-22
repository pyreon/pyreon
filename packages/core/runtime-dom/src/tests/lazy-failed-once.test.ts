/**
 * #5458: one failed load of a `lazy()` is one failure for every place on the
 * page that waited for it. Each shows it, and none of those renders loads
 * again; a new load starts with a new mount or an `<ErrorBoundary>` reset.
 */
import { type ComponentFn, ErrorBoundary, h, lazy, Suspense, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disableHydrationWarnings, hydrateRoot, mount } from '../index'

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

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** A loader that fails its first `failures` calls, `ms` late (`0`: at once). A load without end stops at 50. */
function flaky(failures: number, ms = 0) {
  const calls = { n: 0 }
  const load = async (): Promise<{ default: ComponentFn }> => {
    const call = ++calls.n
    if (call > 50) return new Promise(() => {})
    if (ms > 0) await wait(ms)
    if (call <= failures) throw new Error(`offline ${call}`)

    return { default: () => h('p', { class: 'ok' }, 'loaded') }
  }

  return { calls, load }
}

const suspense = (child: VNodeChild) => h(Suspense, { fallback: h('i', null, 'wait') }, child)

/** Boundaries whose resets can be called, by the order in which they failed. */
function boundaries() {
  const resets: (() => void)[] = []
  const boundary = (child: () => VNodeChild) =>
    h(ErrorBoundary, {
      fallback: (error: unknown, reset: () => void) => {
        resets.push(reset)

        return h('b', null, (error as Error).message)
      },
      children: child,
    })

  return { boundary, resets }
}

const texts = (selector: string) => Array.from(container.querySelectorAll(selector), (el) => el.textContent)

describe.each([0, 10])('a load that fails after %i ms', (ms) => {
  describe.each([2, 3])('in %i places', (places) => {
    const each = (place: () => VNodeChild) => h('div', null, ...Array.from({ length: places }, place))
    const { boundary } = boundaries()

    it.each<[string, (Page: ComponentFn) => VNodeChild, number]>([
      ['a Suspense each', (Page) => each(() => suspense(h(Page, null))), 0],
      ['a boundary and a Suspense each', (Page) => each(() => boundary(() => suspense(h(Page, null)))), places],
      ['a boundary each', (Page) => each(() => boundary(() => h(Page, null))), places],
      ['one boundary, a Suspense each', (Page) => boundary(() => each(() => suspense(h(Page, null)))), 1],
      ['one boundary, one Suspense', (Page) => boundary(() => suspense(each(() => h(Page, null)))), 1],
      ['a Suspense each, deeper', (Page) => each(() => suspense(h('span', null, h(Page, null)))), 0],
      ['one without, the others with a Suspense', (Page) => h('div', null, h(Page, null), each(() => suspense(h(Page, null)))), 0],
    ])('%s: is loaded once', async (_, tree, shown) => {
      const { calls, load } = flaky(Number.POSITIVE_INFINITY, ms)
      unmount = mount(tree(lazy(load)), container)
      await wait(ms + 30)
      expect(calls.n).toBe(1)
      expect(texts('b')).toEqual(Array.from({ length: shown }, () => 'offline 1'))
      // No place still waits.
      expect(texts('i')).toEqual([])
    })
  })

  it('a reset loads again, once, and the other places keep their error', async () => {
    const { calls, load } = flaky(2, ms)
    const Page = lazy(load)
    const { boundary, resets } = boundaries()
    const place = () => boundary(() => suspense(h(Page, null)))
    unmount = mount(h('div', null, place(), place(), place()), container)
    await wait(ms + 10)
    resets[0]?.()
    expect(texts('i')).toEqual(['wait'])
    await wait(ms + 10)
    expect(calls.n).toBe(2)
    expect(texts('b').sort()).toEqual(['offline 1', 'offline 1', 'offline 2'])
    // Two resets at once share the new load.
    resets[1]?.()
    resets[2]?.()
    await wait(ms + 10)
    expect(calls.n).toBe(3)
    expect(texts('.ok')).toHaveLength(2)
  })

  it('a place that is mounted later loads again, once, and what waits on the page follows', async () => {
    const { calls, load } = flaky(2, ms)
    const Page = lazy(load)
    const more = signal(0)
    unmount = mount(
      h('div', null, suspense(h(Page, null)), suspense(h(Page, null)), () => (more() > 0 ? suspense(h(Page, null)) : null)),
      container,
    )
    await wait(ms + 10)
    expect(calls.n).toBe(1)
    // It fails again: that is news for all three, and no reason to load.
    more.set(1)
    await wait(ms + 30)
    expect(calls.n).toBe(2)
    more.set(0)
    more.set(1)
    await wait(ms + 10)
    expect(calls.n).toBe(3)
    expect(texts('.ok')).toHaveLength(3)
  })

  it('a Suspense whose child goes away and comes back loads again', async () => {
    const { calls, load } = flaky(1, ms)
    const Page = lazy(load)
    const open = signal(true)
    unmount = mount(h('div', null, h(Suspense, { fallback: 'wait' }, () => (open() ? h(Page, null) : null)), suspense(h(Page, null))), container)
    await wait(ms + 10)
    open.set(false)
    expect(calls.n).toBe(1)
    open.set(true)
    await wait(ms + 10)
    expect(calls.n).toBe(2)
    expect(texts('.ok')).toHaveLength(2)
  })
})

describe('hydration, when the load fails in the browser', () => {
  beforeEach(() => disableHydrationWarnings())

  it.each([
    [2, 0],
    [3, 0],
    [2, 10],
    [3, 10],
  ])('%i places, %i ms: every place shows the error, a reset loads again', async (places, ms) => {
    const { boundary, resets } = boundaries()
    const tree = (Page: ComponentFn) =>
      h('div', null, ...Array.from({ length: places }, () => boundary(() => suspense(h(Page, null)))))
    container.innerHTML = await renderToString(tree(lazy(flaky(0).load)))
    expect(texts('.ok')).toHaveLength(places)
    const { calls, load } = flaky(1, ms)
    unmount = hydrateRoot(container, tree(lazy(load)))
    await wait(ms + 20)
    expect(calls.n).toBe(1)
    expect(texts('b')).toEqual(Array.from({ length: places }, () => 'offline 1'))
    expect(texts('.ok')).toEqual([])
    for (const reset of resets.splice(0)) reset()
    await wait(ms + 20)
    expect(calls.n).toBe(2)
    expect(texts('.ok')).toHaveLength(places)
  })
})
