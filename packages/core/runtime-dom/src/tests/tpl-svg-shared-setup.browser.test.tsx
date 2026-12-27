/**
 * What a component's JSX reads, it reads in the setup: values, hooks and
 * effects, also when the root is a tag HTML shares with SVG (review of #5326).
 */
import { h, lazy, type VNode } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { _rsCollapse, _rsCollapseDyn, _rsCollapseDynH, _rsCollapseH, _tplNs, hydrateRoot, mount } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as F from './fixtures/svg-shared-setup.fixture'

function render(app: VNode): { el: HTMLElement; unmount: () => void } {
  const el = document.body.appendChild(document.createElement('div'))

  return { el, unmount: mount(app, el) }
}

const hrefs = (el: HTMLElement): (string | null)[] => [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'))

beforeEach(() => {
  F.log.length = 0
  document.body.innerHTML = ''
})

describe('a shared-tag root reads its JSX in the setup', () => {
  it('a value that changes during a .map()', () => {
    expect(hrefs(render(h(F.Crumbs, { parts: ['a', 'b', 'c'] })).el)).toEqual(['/a', '/a/b', '/a/b/c'])
  })

  it('a value that changes during a loop', () => {
    expect(hrefs(render(h(F.LoopLinks, { parts: ['a', 'b', 'c'] })).el)).toEqual(['#1', '#2', '#3'])
  })

  it('a value that changes between two elements', () => {
    expect(hrefs(render(h(F.NextHref, null)).el)).toEqual(['#1', '#2'])
  })

  it('a ref of an element kept in a const is set at the mount', () => {
    expect(render(h(F.RefInSetup, null)).el.firstElementChild?.getAttribute('title')).toBe('null')
    expect(F.log).toEqual(['set'])
  })

  it('a hook in an attribute belongs to the component', async () => {
    const { unmount } = render(h(F.HookInJsx, null))
    await flush()
    unmount()
    expect(F.log).toEqual(['mount', 'unmount'])
  })

  it('an effect in an attribute ends with the component', async () => {
    const { unmount } = render(h(F.EffectInJsx, null))
    unmount()
    F.log.length = 0
    F.tick.update((n) => n + 1)
    await flush()
    expect(F.log).toEqual([])
  })
})

const nsOf = (el: ParentNode, id: string): string[] =>
  [...el.querySelectorAll(`[data-testid="${id}"]`)].map((e) => (e.namespaceURI ?? '').replace(/.*\//, ''))

describe('a shared-tag root is built for the parent it goes into', () => {
  it('a component called in a child accessor, also when it runs again', async () => {
    const n = signal(1)
    const { el } = render(h(F.Called as never, { n }))
    expect([nsOf(el, 'svg-1'), nsOf(el, 'html-1')]).toEqual([['svg'], ['xhtml']])
    n.set(2)
    await flush()
    expect([nsOf(el, 'svg-2'), nsOf(el, 'html-2')]).toEqual([['svg'], ['xhtml']])
  })

  it('a text slot that gets an element later', async () => {
    const on = signal(false)
    const { el } = render(h(F.Upgraded as never, { on }))
    expect(el.textContent).toBe('text')
    for (const show of [true, false, true]) {
      on.set(show)
      await flush()
      expect(nsOf(el, 'up')).toEqual(show ? ['svg'] : [])
    }
  })

  it('a text slot in a component of a shared tag', async () => {
    const on = signal(false)
    const { el } = render(h(F.Texts as never, { on }))
    expect(el.textContent).toBe('sh')
    on.set(true)
    await flush()
    expect([nsOf(el, 'text-svg'), nsOf(el, 'text-html')]).toEqual([['svg'], ['xhtml']])
  })

  it('a keyed list that turns into one element', async () => {
    const list = signal(true)
    const { el } = render(h(F.ListOrOne as never, { list }))
    expect(nsOf(el, 'list')).toEqual(['svg', 'svg'])
    list.set(false)
    await flush()
    expect(nsOf(el, 'one')).toEqual(['svg'])
  })

  it('the items of a <TransitionGroup>', async () => {
    const items = signal(['a'])
    const { el } = render(h(F.Group as never, { items }))
    await flush()
    items.set(['a', 'b'])
    await flush()
    expect(nsOf(el, 'item')).toEqual(['svg', 'svg'])
  })

  it('both arms of a condition', async () => {
    const { el } = render(h(F.Arms, null))
    expect([nsOf(el, 'arm-svg'), nsOf(el, 'arm-html')]).toEqual([['svg'], ['xhtml']])
    expect([nsOf(el, 'arm-in-svg'), nsOf(el, 'arm-in-html')]).toEqual([['svg'], ['xhtml']])
    ;(el.querySelector('[data-testid="arms"]') as Element & { flip(): void }).flip()
    await flush()
    expect(el.textContent).toBe('yyyy')
    expect([nsOf(el, 'arm-svg'), nsOf(el, 'arm-html')]).toEqual([['svg'], ['xhtml']])
    expect([nsOf(el, 'arm-in-svg'), nsOf(el, 'arm-in-html')]).toEqual([['svg'], ['xhtml']])
  })

  it('the elements of a fragment a component returns', () => {
    const { el } = render(h(F.Fragments, null))
    expect(nsOf(el, 'frag-svg')).toEqual(['svg', 'svg'])
    expect(nsOf(el, 'frag-html')).toEqual(['xhtml', 'xhtml'])
  })

  it('an element kept in a variable is right, a called component warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(nsOf(render(h(F.KeptElement, null)).el, 'kept')).toEqual(['svg'])
      expect(warn).not.toHaveBeenCalled()
      expect(nsOf(render(h(F.KeptCall, null)).el, 'kept')).toEqual(['xhtml'])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('A compiled <a>')
    } finally {
      warn.mockRestore()
    }
  })

  it('an element kept in a variable for a <foreignObject> is HTML, and one can see it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const { el } = render(h('svg', { width: 300, height: 100 }, h(F.KeptForHtml, { names: ['one', 'two'] })))
      expect(nsOf(el, 'for-html')).toEqual(Array.from({ length: 8 }, () => 'xhtml'))
      for (const link of el.querySelectorAll('a, font')) expect(link.getBoundingClientRect().width).toBeGreaterThan(0)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('one that is also used in SVG goes with the component, and warns in HTML', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(nsOf(render(h('svg', null, h(F.KeptForBoth, { inHtml: false }))).el, 'for-both')).toEqual(['svg'])
      expect(warn).not.toHaveBeenCalled()
      expect(nsOf(render(h('svg', null, h(F.KeptForBoth, { inHtml: true }))).el, 'for-both')).toEqual(['svg'])
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })

  it.each([
    ['as its child', () => h(F.KeptForDrawing, { how: 'child' })],
    ['as a prop', () => h(F.KeptForDrawing, { how: 'prop' })],
    ['a title as a prop', () => h(F.KeptForDrawing, { how: 'title' })],
    ['in a <foreignObject>', () => h('svg', null, h(F.KeptForDrawingInHtml, null))],
  ])('an HTML element that another component puts into its <svg> warns: %s', (_, page) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(nsOf(render(page()).el, 'for-drawing')).toEqual(['xhtml'])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('a tag HTML shares with SVG')
    } finally {
      warn.mockRestore()
    }
  })

  it('content that is mounted while a <Suspense> holds it off the screen', async () => {
    let done: (m: { default: () => null }) => void = () => undefined
    const Slow = lazy(() => new Promise<{ default: () => null }>((resolve) => (done = resolve)))
    const on = signal(false)
    const { el } = render(h(F.OffScreen as never, { on, lazy: Slow }))
    await flush()
    expect(el.textContent).toBe('wait')
    on.set(true)
    await flush()
    expect(el.textContent).toBe('wait')
    done({ default: () => null })
    await vi.waitFor(() => expect(el.textContent).toBe('xrow'))
    expect(nsOf(el, 'off')).toEqual(['svg', 'svg'])
  })

  it('a setup that throws leaves no parent behind', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      render(h(F.ThrowsInSvg, null))
      const outside = F.Label({ id: 'outside' }) as unknown as { el: Element }
      expect(outside.el.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
    } finally {
      error.mockRestore()
    }
  })

  it('portals out of an svg, into another one and back', async () => {
    const on = signal(false)
    const html = document.body.appendChild(document.createElement('div'))
    const svg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    render(h(F.Portals as never, { html, svg, on }))
    on.set(true)
    await flush()
    const ns = (id: string) => nsOf(document.body, id)
    expect(['before', 'after', 'after-late'].map(ns)).toEqual([['svg'], ['svg'], ['svg']])
    expect(['out', 'out-late', 'out-after'].map(ns)).toEqual([['xhtml'], ['xhtml'], ['xhtml']])
    expect(['in', 'in-late'].map(ns)).toEqual([['svg'], ['svg']])
  })

  it('a portal from HTML into an svg', () => {
    const svg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    render(h(F.PortalIntoSvg as never, { svg }))
    expect([nsOf(document.body, 'in'), nsOf(document.body, 'html-after')]).toEqual([['svg'], ['xhtml']])
  })

  it('a mount into an svg, and the mount after it', () => {
    const svg = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    mount(h(F.Label, { id: 'root' }), svg)
    expect(nsOf(svg, 'root')).toEqual(['svg'])
    expect(nsOf(render(h(F.Label, { id: 'next' })).el, 'next')).toEqual(['xhtml'])
  })

  it('the siblings of a component that throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const { el } = render(h(F.ThrowsBetween, null))
      expect([nsOf(el, 'svg-after'), nsOf(el, 'html-after')]).toEqual([['svg'], ['xhtml']])
    } finally {
      error.mockRestore()
    }
  })

  it('a <For> row that throws in the middle of a pass leaves no parent behind', async () => {
    const errors: unknown[] = []
    setErrorHandler((err) => errors.push(err))
    try {
      const rows = signal(['a'])
      const { el } = render(h(F.ThrowingRows as never, { rows }))
      expect(nsOf(el, 'row')).toEqual(['svg'])
      rows.set(['a', 'b', 'bad', 'c'])
      await flush()
      expect(errors.map(String)).toEqual(['Error: row'])
      const outside = F.Label({ id: 'outside' }) as unknown as { el: Element }
      expect(outside.el.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
    } finally {
      setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
    }
  })

  it('a node built after a hydration mismatch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const el = document.body.appendChild(document.createElement('div'))
      el.innerHTML = '<div><svg><circle></circle></svg><svg><circle></circle></svg></div>'
      hydrateRoot(el, h(F.Mismatch, { rows: ['a', 'b'] }))
      await flush()
      expect(nsOf(el, 'mis')).toEqual(['svg'])
      expect(nsOf(el, 'mis-row')).toEqual(['svg', 'svg'])
    } finally {
      warn.mockRestore()
    }
  })

  it('a collapsed rocketstyle link', () => {
    const link = _rsCollapse('<a data-testid="rs">x</a>', 'c', 'c', () => false, null, _tplNs)
    const { el } = render(h('div', null, h('svg', null, link as never), h('p', null, link as never)))
    expect(nsOf(el, 'rs')).toEqual(['svg', 'xhtml'])
  })

  // `className` of an SVG element cannot be set: every helper writes the attribute.
  const HTML = '<a data-testid="rs">x</a>'
  const COLLAPSED: Record<string, (dark: () => boolean) => unknown> = {
    'one class': () => _rsCollapse(HTML, 'l', 'l', () => false, null, _tplNs),
    'a class per mode': (dark) => _rsCollapse(HTML, 'l', 'd', dark, null, _tplNs),
    handlers: (dark) => _rsCollapseH(HTML, 'l', 'd', dark, { onClick: () => F.log.push('click') }, null, _tplNs),
    'a dynamic value': (dark) => _rsCollapseDyn(HTML, ['l', 'd'], () => 0, dark, null, _tplNs),
    'a dynamic value and handlers': (dark) =>
      _rsCollapseDynH(HTML, ['l', 'd'], () => 0, dark, { onClick: () => F.log.push('click') }, null, _tplNs),
  }

  for (const [name, link] of Object.entries(COLLAPSED)) {
    for (const how of ['mounted', 'hydrated']) {
      it(`a collapsed link with ${name}, ${how}`, async () => {
        const dark = signal(false)
        const app = h('div', null, h('svg', null, link(dark) as never), h('p', null, link(dark) as never))
        const el = document.body.appendChild(document.createElement('div'))
        const a = '<a data-testid="rs" class="l">x</a>'
        if (how === 'hydrated') el.innerHTML = `<div><svg>${a}</svg><p>${a}</p></div>`
        const unmount = how === 'hydrated' ? hydrateRoot(el, app) : mount(app, el)
        const classes = () => [...el.querySelectorAll('[data-testid="rs"]')].map((e) => e.getAttribute('class'))
        expect(nsOf(el, 'rs')).toEqual(['svg', 'xhtml'])
        expect(classes()).toEqual(['l', 'l'])
        dark.set(true)
        await flush()
        expect(classes()).toEqual(name === 'one class' ? ['l', 'l'] : ['d', 'd'])
        for (const e of el.querySelectorAll('a')) e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        expect(F.log).toEqual(name.includes('handlers') ? ['click', 'click'] : [])
        unmount()
      })
    }
  }
})
