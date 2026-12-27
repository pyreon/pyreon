/**
 * `onMount` runs after the tree that is being mounted is in the document (#5537). The same cases run in happy-dom and
 * in Chromium, on shapes compiled by the real transform (`fixtures/on-mount-inserted.fixture.tsx`).
 *
 * The order: every setup, refs, the insertion, then the hooks: children before parents, siblings in document order.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import * as fixture from './fixtures/on-mount-inserted.fixture'

const shapes = { ...fixture }
const { order, seen } = shapes

export function onMountInsertedCases(options: { layout: boolean }): void {
  const cleanups: (() => void)[] = []

  const host = (html = ''): HTMLElement => {
    const el = document.createElement('div')
    el.innerHTML = html
    document.body.append(el)
    cleanups.push(() => el.remove())

    return el
  }

  const show = (Comp: unknown, props: Record<string, unknown> | null = null, into = host()): (() => void) => {
    const dispose = mount(h(Comp as never, props as never), into)
    cleanups.unshift(dispose)

    return dispose
  }

  /** Each named probe ran its hook once, in the document, could take the focus and (in a browser) has a width. */
  const expectInserted = (...names: string[]) => {
    expect(seen.map((s) => ({ ...s, width: options.layout ? s.width > 0 : true }))).toEqual(
      names.map((name) => ({ name, connected: true, focused: true, width: true })),
    )
  }

  beforeEach(shapes.reset)
  afterEach(() => {
    for (const end of cleanups.splice(0)) end()
  })

  describe('position of the component', () => {
    for (const name of ['Root', 'InElement', 'AfterSibling', 'InComponent', 'InSlot', 'InPortal'] as const) {
      it(`mount(): ${name}`, () => {
        show(shapes[name])
        expectInserted('a')
      })
    }

    it('mount(): inside an element made by h()', () => {
      show(() => h('main', null, h('h1', null, 'Title'), h(shapes.Probe, { name: 'a' })))
      expectInserted('a')
    })

    it('mount(): an element that holds a component in a variable, given to mount() itself', () => {
      cleanups.unshift(shapes.mountElement(mount, host()))
      expectInserted('a')
    })

    for (const name of ['ShowDirect', 'ShowInElement', 'TernaryInElement', 'PortalInShow'] as const) {
      it(`a condition that opens: ${name}`, () => {
        const on = signal(false)
        show(shapes[name], { on })
        expect(seen).toEqual([])
        on.set(true)
        expectInserted('a')
      })

      it(`a condition that is open from the start: ${name}`, () => {
        show(shapes[name], { on: signal(true) })
        expectInserted('a')
      })
    }

    it('<For>: the first rows, and a row that is added', () => {
      const rows = signal([1, 2])
      show(shapes.Rows, { rows })
      expectInserted('1', '2')
      rows.set([1, 3, 2])
      expectInserted('1', '2', '3')
    })

    it('<For>: 1,000 rows, each once and in document order', () => {
      const ids = Array.from({ length: 1000 }, (_, i) => i)
      const rows = signal<number[]>([])
      show(shapes.Rows, { rows })
      rows.set(ids)
      expect(seen.map((s) => s.name)).toEqual(ids.map(String))
      expect(seen.filter((s) => s.connected)).toHaveLength(1000)
    })

    it('an async component', async () => {
      const page = shapes.createAsyncPage()
      show(page.App)
      page.load()
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expectInserted('a')
    })

    it('hydration keeps the server element and runs the hook on it', () => {
      const root = host('<main><input data-name="a"></main>')
      const input = root.querySelector('input')
      cleanups.unshift(hydrateRoot(root, h(shapes.InElement, null)))
      expect(root.querySelector('input')).toBe(input)
      expectInserted('a')
    })

    it('a target outside the document: after the insertion into that target', () => {
      const target = document.createElement('div')
      let inside = false
      const Comp = () => h('main', null, h(shapes.Host, { mountInto: (el: Element) => ((inside = target.contains(el)), () => {}) }))
      show(Comp, null, target)
      expect(inside).toBe(true)
    })
  })

  describe('<Suspense>', () => {
    it('hooks of the content wait until the content is shown, and run once', async () => {
      const page = shapes.createLazyPage()
      const root = host()
      show(page.App, null, root)
      expect(root.textContent).toBe('Loading')
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(seen).toEqual([])
      page.load()
      await vi.waitFor(() => expect(root.querySelectorAll('input')).toHaveLength(2))
      expectInserted('sibling', 'a')
    })

    it('content that is shown, hidden for another load and shown again runs its hooks once', async () => {
      const page = shapes.createSecondLoad()
      const on = signal(false)
      const root = host()
      show(page.App, { on }, root)
      expectInserted('sibling')
      on.set(true)
      expect(root.textContent).toBe('Loading')
      page.load()
      await vi.waitFor(() => expect(root.querySelectorAll('input')).toHaveLength(2))
      expectInserted('sibling', 'a')
    })

    for (const isChartFirst of [false, true]) {
      it(`a new part that loads something keeps the focus its hook set, the load ${isChartFirst ? 'before' : 'after'} it`, async () => {
        const page = shapes.createNewPart()
        const on = signal(false)
        const root = host()
        show(page.App, { on, isChartFirst }, root)
        on.set(true)
        expect(root.textContent).toBe('Loading')
        expect(seen).toEqual([])
        page.load()
        await vi.waitFor(() => expect(root.textContent).toBe('Chart'))
        expectInserted('field')
        expect(document.activeElement).toBe(root.querySelector('input'))
      })
    }

    it('content that is removed while it waits never runs its hooks', async () => {
      const page = shapes.createLazyPage()
      const dispose = show(page.App)
      dispose()
      page.load()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(seen).toEqual([])
    })
  })

  describe('order', () => {
    it('every setup, then every hook: children before parents, siblings in document order', () => {
      show(shapes.Family)
      const names = ['grandchild', 'first', 'second', 'parent']
      expect(order.filter((o) => o.startsWith('hook'))).toEqual(names.map((n) => `hook ${n}`))
      const firstHook = order.findIndex((o) => o.startsWith('hook'))
      expect(order.slice(firstHook).every((o) => o.startsWith('hook'))).toBe(true)
      expect(order.slice(0, firstHook).sort()).toEqual([...names.map((n) => `ref ${n}`), ...names.map((n) => `setup ${n}`)].sort())
    })

    it('a mount inside a hook runs its own hooks before it returns', () => {
      show(shapes.Host, { mountInto: (el: Element) => mount(h(shapes.InElement, null), el) })
      expect(order).toEqual([
        'setup late sibling',
        'hook late sibling',
        'host starts',
        'setup a',
        'hook a',
        'host ends',
      ])
      expectInserted('late sibling', 'a')
    })

    it('two roots: a root mounted in the setup of another is done when its mount() returns', () => {
      const other = host()
      const Outer = () => {
        cleanups.unshift(mount(h(shapes.InElement, null), other))
        order.push('outer setup ends')

        return h('main', null, h(shapes.Probe, { name: 'outer' }))
      }
      show(Outer)
      expect(order).toEqual(['setup a', 'hook a', 'outer setup ends', 'setup outer', 'hook outer'])
      expectInserted('a', 'outer')
    })
  })

  describe('errors and removal', () => {
    it('a hook that throws is reported and stops no other', () => {
      const error = new Error('hook failed')
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      show(shapes.ThrowInTheMiddle, { error })
      expect(log.mock.calls.some((call) => call.includes(error))).toBe(true)
      log.mockRestore()
      expect(order.filter((o) => o.startsWith('hook'))).toEqual([
        'hook before',
        'hook throws',
        'hook after the throw',
        'hook after',
      ])
      expectInserted('before', 'after')
    })

    it('content that a later sibling closes in its setup never runs its hooks', () => {
      show(shapes.ClosedInSetup, { on: signal(true) })
      expect(order).toEqual(['setup a'])
    })

    it('content that an earlier hook closes never runs its hooks', () => {
      show(shapes.ClosedInHook, { on: signal(true) })
      expect(order).toEqual(['setup a'])
    })

    it('a build that throws runs no hook of what it built, and leaves nothing for the next mount', () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      show(shapes.BuildThrows)
      log.mockRestore()
      show(shapes.InElement)
      expect(order.filter((o) => o === 'hook b')).toHaveLength(1)
      expect(seen.filter((s) => !s.connected)).toEqual([])
    })

    it('a hook runs in its component: context, effects that end with it, one cleanup', () => {
      const tick = signal(0)
      const runs: string[] = []
      const dispose = show(shapes.InContext, { tick, runs })
      tick.set(1)
      dispose()
      tick.set(2)
      expect(runs).toEqual(['provided 0', 'provided 1', 'unmount', 'cleanup'])
    })
  })
}
