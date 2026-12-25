/**
 * An `<a>` is one element in SVG and another in HTML, so each one is built for
 * the parent it goes into. Here: the places where that parent is easy to lose,
 * because the element comes later (a second run, a promise, a chunk), because
 * the server sent something else, or because an `<svg>` was built just before.
 */
import { h, lazy, type VNode, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as F from './fixtures/svg-shared-setup.fixture'

const cleanups: (() => void)[] = []

beforeEach(() => {
  // Most of the hydration cases differ from the server markup on purpose.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const newDiv = () => document.body.appendChild(document.createElement('div'))
const newSvg = () => document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))

const render = (app: VNode, el: Element = newDiv()): Element => {
  cleanups.push(mount(app, el))

  return el
}

const hydrate = (html: string, app: VNode, el: Element = newDiv()): Element => {
  el.innerHTML = html
  cleanups.push(hydrateRoot(el, app))

  return el
}

const nsOf = (el: ParentNode, id: string): string[] =>
  [...el.querySelectorAll(`[data-testid="${id}"]`)].map((e) => (e.namespaceURI ?? '').replace(/.*\//, ''))

const label = (id: string): VNode => h(F.Label, { id })

/** The same child in an `<svg>`, in HTML and in the HTML inside an `<svg>`. */
const everywhere = (child: () => VNodeChild): VNode =>
  h('div', null, h('svg', null, child()), h('p', null, child()), h('svg', null, h('foreignObject', null, child())))

const EVERYWHERE = ['svg', 'xhtml', 'xhtml']

/** The namespace of an element that is made now, outside any mount, as in an event handler. */
const madeNow = (): string | null => (F.Label({ id: 'now' }) as unknown as { el: Element }).el.namespaceURI

const HTML_NS = 'http://www.w3.org/1999/xhtml'

describe('a component of a shared tag is built for its parent', () => {
  it('in an <svg>, in HTML and in a <foreignObject>', () => {
    expect(nsOf(render(everywhere(() => label('here'))), 'here')).toEqual(EVERYWHERE)
  })

  it.each([
    ['nothing', null],
    ['an element', h('g', null)],
  ])('when a child accessor returns it later, after %s', async (_name, before) => {
    const on = signal(false)
    const el = render(everywhere(() => () => (on() ? label('later') : before)))
    on.set(true)
    await flush()
    expect(nsOf(el, 'later')).toEqual(EVERYWHERE)
  })

  it('when it takes the place of a text', async () => {
    const on = signal(false)
    const el = render(everywhere(() => () => (on() ? label('up') : 'text')))
    on.set(true)
    await flush()
    expect(nsOf(el, 'up')).toEqual(EVERYWHERE)
  })

  it('when it is the other arm of a condition', async () => {
    const on = signal(true)
    const el = render(everywhere(() => h(F.TipLink as never, { on })))
    expect(nsOf(el, 'yes')).toEqual(EVERYWHERE)
    on.set(false)
    await flush()
    expect(nsOf(el, 'no')).toEqual(EVERYWHERE)
  })

  it('when an async component returns it', async () => {
    const Late = async () => label('async')
    const el = render(everywhere(() => h(Late as never, null)))
    await vi.waitFor(() => expect(nsOf(el, 'async')).toEqual(EVERYWHERE))
  })
})

describe('the same after hydration, where the server sent something else', () => {
  /** What `everywhere` renders, with `kid` for the child. Not a `<b>`: the parser moves it out of an `<svg>`. */
  const markup = (kid: string) =>
    `<div><svg>${kid}</svg><p>${kid}</p><svg><foreignObject>${kid}</foreignObject></svg></div>`

  it('a component', () => {
    expect(nsOf(hydrate(markup('<g></g>'), everywhere(() => label('c'))), 'c')).toEqual(EVERYWHERE)
  })

  it('a component called in a child accessor', () => {
    const el = hydrate(markup('<g></g>'), everywhere(() => () => F.Label({ id: 'called' })))
    expect(nsOf(el, 'called')).toEqual(EVERYWHERE)
  })

  it('a component called where a text was', async () => {
    const on = signal(false)
    const el = hydrate(markup('text'), everywhere(() => () => (on() ? F.Label({ id: 'text' }) : 'text')))
    on.set(true)
    await flush()
    expect(nsOf(el, 'text')).toEqual(EVERYWHERE)
  })

  it('a root in an <svg>', () => {
    const svg = newSvg()
    hydrate('<g></g>', label('root'), svg)
    expect(nsOf(svg, 'root')).toEqual(['svg'])
  })

  it('an async component', async () => {
    const Late = async () => label('async')
    const el = hydrate(markup('<!--$pas--><g></g><!--$pae-->'), everywhere(() => h(Late as never, null)))
    await vi.waitFor(() => expect(nsOf(el, 'async')).toEqual(EVERYWHERE))
  })

  it('a lazy component that loads later', async () => {
    const Late = lazy(async () => ({ default: () => label('lazy') }))
    const el = hydrate(markup('<!--$--><g></g><!--/$-->'), everywhere(() => h(Late as never, null)))
    await vi.waitFor(() => expect(nsOf(el, 'lazy')).toEqual(EVERYWHERE))
  })
})

describe('an element made by hand is HTML', () => {
  it('after a mount into an <svg>', () => {
    render(label('in'), newSvg())
    expect(madeNow()).toBe(HTML_NS)
  })

  it('after an update that built an <svg>', async () => {
    const on = signal(false)
    const el = render(h('div', null, () => (on() ? h('svg', null, label('in')) : h('b', null))))
    on.set(true)
    await flush()
    expect(nsOf(el, 'in')).toEqual(['svg'])
    expect(madeNow()).toBe(HTML_NS)
  })
})
