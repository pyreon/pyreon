/**
 * A function child that fails while the page hydrates, and works again later. The server's content stays on the page until
 * the child shows something else, and goes with it: from then on the page is the one that `mount()` gives.
 */
import { ErrorBoundary, For, h, type VNodeChild } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { hydrateRoot, mount } from '../index'

interface State {
  tab: () => string
  /** Throws while the page is broken. */
  bad: () => string
  live: () => string
}

type Part = (state: State) => VNodeChild

const text = ({ bad }: State): VNodeChild => h('p', null, () => bad())
const row = (state: State, id: number): VNodeChild => h('li', { key: id }, h('u', null, () => state.live()), id === 2 ? () => state.bad() : 'one')

const PARTS: Record<string, Part> = {
  'a text': text,
  'an attribute': ({ bad }) => h('p', { title: () => bad() }, 'x'),
  'a ref': ({ bad }) => h('p', { ref: (el: Element | null) => void (el && bad()) }, 'x'),
  'a function in a function': (state) => () => text(state),
  'a function that is text': ({ bad }) => () => bad(),
  'the last of several nodes': (state) => ['x', h('u', null, () => state.live()), text(state)],
  'the first of several nodes': (state) => [text(state), h('u', null, () => state.live()), 'x'],
  'a function in an element': (state) => h('div', null, h('u', null, () => state.live()), () => text(state)),
  'a component': (state) => h(() => text(state), null),
  'a row of a list': (state) => h(For, { each: () => [1, 2, 3], by: (id: number) => id, children: (id: number) => row(state, id) } as never),
  'a row with a key': (state) => [1, 2, 3].map((id) => row(state, id)),
  'a row without a key': (state) => [1, 2, 3].map((id) => h('i', null, id === 2 ? () => state.bad() : 'one')),
}

const PLACES: Record<string, (part: () => VNodeChild) => VNodeChild> = {
  'the only child': (part) => h('main', null, part),
  'between others': (part) => h('main', null, h('b', null, 'before'), part, h('b', null, 'behind')),
  'next to one like it': (part) => h('main', null, part, part),
  'what a component returns': (part) => h(() => part, null),
  'the whole page': (part) => part,
}

function open(place: (part: () => VNodeChild) => VNodeChild, part: Part, html?: string) {
  const el = document.body.appendChild(document.createElement('div'))
  const [tab, live, isBroken] = [signal('a'), signal('n'), signal(html !== undefined)]
  const bad = (): string => {
    if (isBroken.peek()) throw new Error('bad')

    return 'x'
  }
  const page = place(() => (tab() === 'a' ? part({ tab, bad, live }) : 'other'))
  if (html !== undefined) el.innerHTML = html

  return { el, tab, live, isBroken, page, stop: html === undefined ? mount(page, el) : hydrateRoot(el, page) }
}

const seen = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

const fromServer = (place: (part: () => VNodeChild) => VNodeChild, part: Part): Promise<string> =>
  renderToString(place(() => part({ tab: () => 'a', bad: () => 'x', live: () => 'n' })) as never)

describe.each(Object.entries(PLACES))('a part that fails while the page hydrates: %s', (_place, place) => {
  let errors: unknown[]
  beforeEach(() => {
    errors = []
    setErrorHandler((err) => errors.push(err))
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    setErrorHandler(() => {})
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it.each(Object.entries(PARTS))('%s', async (_name, part) => {
    const html = await fromServer(place, part)
    const { el, tab, live, isBroken, stop } = open(place, part, html)
    const clean = open(place, part)
    const both = (next: string): void => {
      tab.set(next)
      clean.tab.set(next)
    }
    if (part !== PARTS['a row with a key']) expect(seen(el)).toBe(html.replace(/<!--.*?-->/g, ''))

    both('b')
    expect(seen(el)).toBe(seen(clean.el))
    expect(_hasSubscribers(live)).toBe(false)

    isBroken.set(false)
    both('a')
    expect(seen(el)).toBe(seen(clean.el))
    live.set('m')
    clean.live.set('m')
    expect(seen(el)).toBe(seen(clean.el))

    both('b')
    expect(seen(el)).toBe(seen(clean.el))
    stop()
    expect(seen(el)).toBe('')
    expect(_hasSubscribers(live)).toBe(false)
  })

  it.each(Object.entries(PARTS))('%s, and the page ends while it is broken', async (_name, part) => {
    const { el, live, stop } = open(place, part, await fromServer(place, part))
    stop()
    expect(seen(el)).toBe('')
    expect(_hasSubscribers(live)).toBe(false)
  })

  it.each(Object.entries(PARTS))('%s, and an error boundary takes its place', async (_name, part) => {
    const guarded = (inner: () => VNodeChild): VNodeChild => h('section', null, h(ErrorBoundary, { fallback: () => 'sorry' } as never, place(inner)))
    const { el, live, stop } = open(guarded, part, await fromServer(guarded, part))
    expect(seen(el)).toBe('<section>sorry</section>')
    expect(_hasSubscribers(live)).toBe(false)
    stop()
    expect(seen(el)).toBe('')
  })

  it('a part whose first text is not the one of the server', async () => {
    const mine = (first: string): Part => (state) => [first, text(state)]
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { el, tab, stop } = open(place, mine('new'), await fromServer(place, mine('old')))
    const clean = open(place, mine('new'))
    tab.set('b')
    clean.tab.set('b')
    expect(seen(el)).toBe(seen(clean.el))
    stop()
    expect(seen(el)).toBe('')
  })

  it('tells the error handler once', async () => {
    open(place, PARTS['a text']!, await fromServer(place, PARTS['a text']!))
    expect(errors.map(String)).toEqual(place === PLACES['next to one like it'] ? ['Error: bad', 'Error: bad'] : ['Error: bad'])
  })
})

it('a component that is the whole page and fails: the server\'s content stays until the page ends', async () => {
  const html = await renderToString(h(() => h('p', null, 'x'), null))
  setErrorHandler(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const el = document.createElement('div')
  el.innerHTML = html
  const App = (): VNodeChild => {
    throw new Error('bad')
  }
  const stop = hydrateRoot(el, h(App, null))
  expect(seen(el)).toBe('<p>x</p>')
  stop()
  expect(seen(el)).toBe('')
  vi.restoreAllMocks()
})

it.each<[string, VNodeChild]>([
  ['a text', () => 'a'],
  ['an element', () => h('p', null, 'a')],
])('a function that is the whole page and shows %s: what is left over goes', async (_name, page) => {
  const el = document.createElement('div')
  el.innerHTML = `${await renderToString((page as () => VNodeChild)() as never)}<hr>`
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const stop = hydrateRoot(el, page)
  expect(el.querySelector('hr')).toBe(null)
  stop()
  expect(seen(el)).toBe('')
  vi.restoreAllMocks()
})

it.each<[string, VNodeChild]>([
  ['a function', () => null],
  ['a function with a component', () => h(() => null, null)],
  ['a component', h(() => null, null)],
])('%s that renders nothing leaves what was in the container', (_name, page) => {
  const el = document.createElement('div')
  el.innerHTML = '<p>other</p>'
  const stop = hydrateRoot(el, page)
  expect(seen(el)).toBe('<p>other</p>')
  stop()
  expect(seen(el)).toBe('<p>other</p>')
})
