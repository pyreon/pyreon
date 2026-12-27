/**
 * A part that worked on the server throws while the browser hydrates it. The page then is what a fresh mount shows: the
 * fallback, in place of all that the server wrote for the boundary. Without a boundary the server's content stays.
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

it.each(Object.keys(parts))('%s throws: the fallback is built once', async (part) => {
  const built: string[] = []
  const Fallback = () => {
    built.push('setup')
    onMount(() => void built.push('mount'))
    onUnmount(() => void built.push('unmount'))

    return 'failed'
  }
  await hydrated(() => h(ErrorBoundary, { fallback: () => (built.push('fallback'), h(Fallback, null)) }, parts[part]!()))
  expect(built).toEqual(['fallback', 'setup', 'mount'])
})

it('nothing that was built before the error goes on', async () => {
  const other = signal(0)
  const runs: string[] = []
  const reads = (name: string) => () => (runs.push(name), String(other()))
  await hydrated(() =>
    h(ErrorBoundary, { fallback: () => 'failed' }, h('b', { title: reads('attribute') }, reads('text')), h('section', null, () => h('p', { title: reads('inner attribute') }, h('u', null, reads('inner text')), () => bad())), h('i', null, reads('after'))),
  )
  runs.length = 0
  other.set(1)
  expect(runs).toEqual([])
})

it('an error of the fallback goes to the boundary outside', async () => {
  const fallback = (err: unknown) => {
    throw err
  }
  const { el } = await hydrated(() => h(ErrorBoundary, { fallback: () => 'outer' }, h('p', null, 'a'), h(ErrorBoundary, { fallback }, h('p', null, () => bad()))))
  expect(content(el)).toBe('outer')
})

it('a boundary that hydrated well shows a later error, and what works again', async () => {
  const user = signal<{ name: string } | null>({ name: 'ann' })
  let reset = () => {}
  const page = () => h(ErrorBoundary, { fallback: (_err, again) => ((reset = again), 'failed') }, h('p', null, () => user()!.name))
  const { el, end } = await hydrated(page)
  expect(content(el)).toBe('<p>ann</p>')
  user.set(null)
  expect(content(el)).toBe('failed')
  user.set({ name: 'bob' })
  reset()
  expect(content(el)).toBe('<p>bob</p>')
  end()
  expect(content(el)).toBe('')
})

it.each(['a row of a <For>', 'an element in a function', 'a row of a .map()'])('without a boundary the content of the server stays: %s', async (part) => {
  const { el } = await hydrated(() => h('main', null, () => h(Fragment, null, h(Comp, null), parts[part]!())))
  expect(content(el)).toContain('<i>c</i>')
  expect(content(el)).toContain('x')
  expect(told).toHaveLength(1)
})
