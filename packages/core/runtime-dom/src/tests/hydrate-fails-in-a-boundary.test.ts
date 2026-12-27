/**
 * A part that worked on the server throws while the browser hydrates it. The page then is what a fresh mount shows: the
 * fallback, in place of all that the server wrote for the boundary. Without a boundary the server's content stays until
 * something else is shown there.
 */
import { ErrorBoundary, For, Fragment, h, onMount, onUnmount, Show, type VNodeChild } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'

let isBroken = false
let told: unknown[] = []
let log: string[] = []

const bad = (): string => {
  if (isBroken) throw new Error('bad')

  return 'x'
}

const Comp = () => {
  onMount(() => void log.push('mount'))
  onUnmount(() => void log.push('unmount'))

  return h('i', null, 'c')
}

const list = () => h(For<number>, { each: () => [1, 2], by: (n) => n, children: (n) => h('li', null, n === 2 ? bad() : n) })
const mapped = (hasKey: boolean) => () => [1, 2].map((n) => h('li', hasKey ? { key: n } : null, () => (n === 2 ? bad() : n)))

const parts: Record<string, () => VNodeChild> = {
  'a row of a <For> in an element': () => h('ul', null, list()),
  'a row of a <For>': list,
  'a row of a keyed .map() in an element': () => h('ul', null, mapped(true)),
  'a row of a keyed .map()': () => mapped(true),
  'a row of a .map()': () => mapped(false),
  'an element that also holds a component': () => h('div', null, h(Comp, null), () => bad()),
  'one of several elements': () => h(Fragment, null, h('div', null, h(Comp, null)), h('p', null, () => bad()), h('p', null, 'after')),
  'a text': () => h('p', null, () => bad()),
  'the function that is the whole content': () => () => bad(),
  'an attribute': () => h('p', { title: () => bad() }, 'x'),
  'the condition of a <Show>': () => h(Show, { when: () => bad() }, h('p', null, 'x')),
  'an element in a function': () => () => h('p', null, () => bad()),
  'a text of a component': () => h(() => h('p', null, h(Comp, null), () => bad()), null),
  'a component': () => h(() => h('p', null, bad()), null),
}

const content = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

/** `page` as the server writes it, hydrated by a browser in which `bad()` throws. */
async function hydrated(page: () => VNodeChild): Promise<{ el: HTMLElement; end: () => void }> {
  const el = document.createElement('div')
  el.innerHTML = await renderToString(page() as never)
  log = []
  isBroken = true

  return { el, end: hydrateRoot(el, page()) }
}

beforeEach(() => {
  isBroken = false
  told = []
  setErrorHandler((err) => told.push(err))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
})

describe.each(Object.keys(parts))('%s throws', (part) => {
  it.each(['failed', null])('fallback %s: as on a fresh mount', async (fallback) => {
    const page = () => h('main', null, h(ErrorBoundary, { fallback: () => fallback }, parts[part]!()), h('footer', null, 'end'))
    const { el, end } = await hydrated(page)
    const fresh = document.createElement('div')
    const endFresh = mount(page(), fresh)
    expect(content(el)).toBe(`<main>${fallback ?? ''}<footer>end</footer></main>`)
    expect(content(fresh)).toBe(content(el))
    expect(told).toEqual([])
    end()
    endFresh()
    expect(content(el)).toBe('')
    // What was built before it has ended, and none of it is told that it is on the page.
    expect(log.filter((entry) => entry === 'mount')).toEqual([])
  })

  it('and reset() shows the content', async () => {
    let reset = () => {}
    const page = () =>
      h(ErrorBoundary, {
        fallback: (_err, again) => {
          reset = again

          return 'failed'
        },
      }, parts[part]!())
    const { el } = await hydrated(page)
    expect(content(el)).toBe('failed')
    isBroken = false
    reset()
    const fresh = document.createElement('div')
    mount(page(), fresh)
    expect(content(el)).toBe(content(fresh))
  })
})

describe('without a boundary the content of the server stays', () => {
  it.each(['a row of a <For>', 'an element in a function', 'a row of a .map()'])('%s: until something else is shown there', async (part) => {
    const shown = signal<'part' | 'other' | 'nothing'>('part')
    const page = () =>
      h('main', null, () => (shown() === 'part' ? h(Fragment, null, h(Comp, null), parts[part]!()) : shown() === 'other' ? 'other' : null))
    for (const next of ['other', 'nothing'] as const) {
      isBroken = false
      shown.set('part')
      const { el, end } = await hydrated(page)
      expect(content(el)).toContain('<i>c</i>')
      expect(content(el)).toContain('x')
      expect(told).toHaveLength(1)
      shown.set(next)
      expect(content(el)).toBe(next === 'other' ? '<main>other</main>' : '<main></main>')
      expect(log).toEqual(['mount', 'unmount'])
      end()
      told = []
    }
  })

  it('goes with the page', async () => {
    const { el, end } = await hydrated(() => h(Fragment, null, () => h('p', null, h(Comp, null), () => bad()), 'end'))
    expect(content(el)).toBe('<p><i>c</i>x</p>end')
    end()
    expect(content(el)).toBe('')
    expect(log).toEqual(['mount', 'unmount'])
  })
})
