/**
 * The wrapper of `.collapse()` writes `overflow` and `transition` while it is
 * closed or moves. An open one has the user's own: on a fresh mount, on a page
 * of the server that sent it open or closed, and after it was closed and
 * opened. A real browser, because `overflow` is two properties there.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { kinetic } from '../index'

const Panel = kinetic('div').collapse({ transition: 'height 20ms linear' })
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const OWN: Record<string, { style: unknown; css: string; seen: string }> = {
  'an object with overflow': { style: { overflow: 'auto' }, css: 'overflow: auto', seen: 'auto auto' },
  'an object with overflowX': { style: { overflowX: 'auto' }, css: 'overflow-x: auto', seen: 'auto auto' },
  clip: { style: { overflow: 'clip' }, css: 'overflow: clip', seen: 'clip clip' },
  'hidden of its own': { style: { overflow: 'hidden' }, css: 'overflow: hidden', seen: 'hidden hidden' },
  'a text': { style: 'overflow: auto', css: 'overflow: auto', seen: 'auto auto' },
  'a text with !important': { style: 'overflow: hidden !important', css: 'overflow: hidden !important', seen: 'hidden hidden' },
  'a variable': { style: { '--own': 'auto', overflow: 'var(--own)' }, css: '--own: auto; overflow: var(--own)', seen: 'auto auto' },
  'a variable in a function': { style: () => ({ '--own': 'auto', overflow: 'var(--own)' }), css: '--own: auto; overflow: var(--own)', seen: 'auto auto' },
  'a function': { style: () => ({ overflow: 'auto' }), css: 'overflow: auto', seen: 'auto auto' },
  nothing: { style: undefined, css: '', seen: 'visible visible' },
}

let host: HTMLElement
let stop: (() => void) | undefined

const wrapper = (): HTMLElement => host.firstElementChild as HTMLElement

const overflow = (): string => {
  const { overflowX, overflowY } = getComputedStyle(wrapper())

  return `${overflowX} ${overflowY}`
}

const page = (style: unknown, show = signal(true)) =>
  h(Panel, { show, ...(style === undefined ? {} : { style }) } as never, 'text') as never

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  stop?.()
  stop = undefined
  host.remove()
  vi.restoreAllMocks()
})

describe.each(Object.keys(OWN))('an open .collapse() whose own overflow is %s', (name) => {
  const { style, css, seen } = OWN[name]!
  /** What the server renders: its own `overflow` comes first, that of a closed wrapper replaces it. */
  const sent = { open: `${css ? `${css}; ` : ''}height: auto`, closed: 'overflow: hidden; height: 0px' }

  it('on a fresh mount', () => {
    stop = mount(page(style), host)
    expect(overflow()).toBe(seen)
  })

  it.each(['open', 'closed'] as const)('sent %s by the server', (state) => {
    host.innerHTML = `<div style="${sent[state]}"><div>text</div></div>`
    const adopted = wrapper()
    stop = hydrateRoot(host, page(style))
    expect(wrapper()).toBe(adopted)
    expect(overflow()).toBe(seen)
    expect(wrapper().style.height).toBe('auto')
    expect(wrapper().style.getPropertyPriority('overflow-x')).toBe(css.includes('!important') ? 'important' : '')
  })

  it.each(['with its animation', 'with reduced motion'])('closed and opened %s', async (how) => {
    if (how === 'with reduced motion') {
      const real = window.matchMedia.bind(window)
      vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
        real(query.includes('prefers-reduced-motion') ? 'all' : query),
      )
    }
    const show = signal(true)
    stop = mount(page(style, show), host)
    show.set(false)
    await wait(100)
    expect(overflow()).toBe('hidden hidden')
    expect(wrapper().getBoundingClientRect().height).toBe(0)

    show.set(true)
    await wait(100)
    expect(overflow()).toBe(seen)
    expect(wrapper().style.height).toBe('auto')
    expect(wrapper().style.getPropertyPriority('overflow-x')).toBe(css.includes('!important') ? 'important' : '')
  })
})

describe('.collapse() that was closed and opened', () => {
  it.each([
    ['', { transition: 'color 1s ease 0s' }],
    [' from a variable', { '--move': 'color 1s', transition: 'var(--move)' }],
  ])('has its own transition%s again', async (_from, style) => {
    const show = signal(true)
    stop = mount(page(style, show), host)
    show.set(false)
    await wait(100)
    show.set(true)
    await wait(100)
    expect(getComputedStyle(wrapper()).transition).toBe('color 1s')
  })

  it('has the overflow that its style function gives by now', async () => {
    const show = signal(true)
    const own = signal('auto')
    stop = mount(page(() => ({ overflow: own() }), show), host)
    show.set(false)
    await wait(100)
    own.set('scroll')
    expect(overflow()).toBe('hidden hidden')
    show.set(true)
    await wait(100)
    expect(overflow()).toBe('scroll scroll')
    own.set('clip')
    expect(overflow()).toBe('clip clip')
  })

  it('closed from the start, opened by a click', async () => {
    const show = signal(false)
    stop = mount(page({ overflow: 'auto' }, show), host)
    expect(overflow()).toBe('hidden hidden')
    show.set(true)
    await wait(100)
    expect(overflow()).toBe('auto auto')
  })
})
