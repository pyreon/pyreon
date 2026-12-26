/** Server content of a component that goes before the browser has hydrated it: an error, a condition, a new page. */
import { ErrorBoundary, For, Fragment, h, lazy, Show, Suspense, type VNode, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot } from '../index'

type Load = () => Promise<string>

const settled = async () => {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve))
}

const never: Load = () => new Promise(() => {})
const fails: Load = () => Promise.reject(new Error('no'))
const works: Load = () => Promise.resolve('Ann')

/** A component with data of its own: `Ann` on the server, `load` in the browser. */
const page = (load: Load, shape: (name: VNode) => VNodeChild): VNodeChild => {
  const Name = async () => h('b', null, await load())

  return ['a', shape(h(Name as never, null)), 'z']
}

const lazyPage = (load: Load, shape: (name: VNode) => VNodeChild): VNodeChild => {
  const Name = lazy(async () => {
    const name = await load()

    return { default: () => h('b', null, name) }
  })

  return ['a', shape(h(Name as never, null)), 'z']
}

let el: HTMLElement
let unmount: () => void

/** The server's page, hydrated by a browser whose request does what `load` says. */
async function hydrated(make: typeof page, load: Load, shape: (name: VNode) => VNodeChild): Promise<void> {
  el.innerHTML = await renderToString(make(works, shape) as never)
  unmount = hydrateRoot(el, make(load, shape) as never)
  await settled()
}

const guard = (...children: VNodeChild[]) =>
  h(ErrorBoundary, { fallback: (e: unknown) => h('i', null, `failed ${(e as Error).message}`) }, ...children)

const wait = (...children: VNodeChild[]) => h(Suspense, { fallback: h('u', null, 'wait') }, ...children)

// Without an ErrorBoundary a failed request leaves the server's content. A failed chunk takes it away.
describe.each([['an async component', page, 'aAnnz'], ['a lazy component', lazyPage, 'az']] as const)(
  '%s that is removed before the browser has it',
  (_what, make, failed) => {
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      el = document.createElement('div')
      document.body.append(el)
    })
    afterEach(() => {
      unmount()
      el.remove()
      vi.restoreAllMocks()
    })

    it.each<[string, (name: VNode) => VNodeChild, string]>([
      ['an ErrorBoundary', (name) => guard(name), 'afailed noz'],
      ['an ErrorBoundary around more', (name) => guard(h('s', null, '1'), name, h('s', null, '2')), 'afailed noz'],
      ['an ErrorBoundary around a <Suspense>', (name) => guard(wait(name)), 'afailed noz'],
      ['an ErrorBoundary in a <Suspense>', (name) => wait(guard(name)), 'afailed noz'],
      ['an ErrorBoundary with a fragment', (name) => guard(h(Fragment, null, name, 'x')), 'afailed noz'],
    ])('its request fails below %s: only the fallback is there', async (_shape, shape, text) => {
      await hydrated(make, fails, shape)
      expect(el.textContent).toBe(text)
    })

    it.each<[string, (open: () => boolean, name: VNode) => VNodeChild]>([
      ['<Show>', (open, name) => h(Show, { when: open }, name)],
      ['a condition', (open, name) => () => (open() ? name : null)],
      ['a condition with more in it', (open, name) => () => (open() ? h(Fragment, null, '1', name, '2') : null)],
      ['<Show> around a <Suspense>', (open, name) => h(Show, { when: open }, wait(name))],
      ['<Show> in a <Suspense>', (open, name) => wait(h(Show, { when: open }, name))],
    ])('%s closes: nothing of it stays, and the answer brings nothing back', async (_shape, shape) => {
      let open = signal(true)
      let answer!: (name: string) => void
      const later: Load = () => new Promise((resolve) => (answer = resolve))
      await hydrated(make, later, (name) => {
        open = signal(true)

        return shape(open, name)
      })
      open.set(false)
      expect(el.textContent).toBe('az')
      answer('Bob')
      await settled()
      expect(el.textContent).toBe('az')
    })

    it.each<[string, Load, string]>([
      ['has not answered', never, 'aAnnz'],
      ['has failed', fails, failed],
    ])('the page is unmounted when the request %s', async (_state, load, text) => {
      await hydrated(make, load, (name) => name)
      expect(el.textContent).toBe(text)
      unmount()
      expect(el.innerHTML).toBe('')
    })
  },
)

it('a component that is async on the server only, and shows nothing in the browser, takes its content with it', async () => {
  const Clock = (inBrowser: boolean) => (() => (inBrowser ? null : Promise.resolve(h('b', null, 'noon')))) as never
  const open = signal(true)
  const shape = (inBrowser: boolean) => ['a', h(Show, { when: open }, h(Clock(inBrowser), null)), 'z']
  const page = document.createElement('div')
  page.innerHTML = await renderToString(shape(false) as never)
  const end = hydrateRoot(page, shape(true) as never)
  expect(page.textContent).toBe('anoonz')
  open.set(false)
  expect(page.textContent).toBe('az')
  end()
})

describe('a lazy component whose chunk fails, in a place that a teardown would leave alone', () => {
  /** A `lazy()` whose chunk the test answers. */
  const chunk = () => {
    let fail = () => {}
    let arrive = () => {}
    const loaded = new Promise<{ default: () => VNode }>((resolve, reject) => {
      fail = () => reject(new Error('no'))
      arrive = () => resolve({ default: () => h('i', null, 'late') })
    })

    return { Part: lazy(() => loaded), fail, arrive }
  }
  const serverPage = (view: (name: VNode) => VNodeChild) => renderToString(lazyPage(works, view) as never)

  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(() => void vi.restoreAllMocks())

  it('its <Suspense> shows the fallback and has put the content away', async () => {
    const more = signal(false)
    const [name, late] = [chunk(), chunk()]
    const view = (part: VNode) => h(Suspense, { fallback: h('u', null, 'wait') }, part, () => (more() ? h(late.Part, null) : null))
    const page = document.createElement('div')
    page.innerHTML = await serverPage(view)
    const end = hydrateRoot(page, ['a', view(h(name.Part, null)), 'z'] as never)
    more.set(true)
    await settled()
    expect(page.textContent).toBe('awaitz')
    name.fail()
    await settled()
    late.arrive()
    await settled()
    expect(page.textContent).toBe('alatez')
    end()
  })

  it('it stands directly in a shadow root', async () => {
    const name = chunk()
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    root.innerHTML = await serverPage((part) => part)
    expect(root.textContent).toBe('aAnnz')
    const end = hydrateRoot(root as unknown as Element, ['a', h(name.Part, null), 'z'] as never)
    name.fail()
    await settled()
    expect(root.textContent).toBe('az')
    end()
  })
})

it('rows that change places while they wait take their content along', async () => {
  const items = signal([1, 2])
  const mark = signal('')
  const answers: (() => void)[] = []
  const rows = (load: () => Promise<void>) => {
    const Row = async (props: { n: number }) => {
      await load()

      return h('b', null, () => `${props.n}${mark()} `)
    }

    return h(For<number>, { each: items, by: (n) => n, children: (n) => h(Row as never, { n }) })
  }
  const page = document.createElement('div')
  page.innerHTML = await renderToString(rows(() => Promise.resolve()))
  const end = hydrateRoot(page, rows(() => new Promise((resolve) => void answers.push(resolve))))
  const nodes = [...page.querySelectorAll('b')]
  const order = () => [...page.querySelectorAll('b')].map((el) => nodes.indexOf(el))
  items.set([2, 1])
  expect(order()).toEqual([1, 0])
  for (const answer of answers) answer()
  await settled()
  mark.set('!')
  expect(page.textContent).toBe('2! 1! ')
  expect(order()).toEqual([1, 0])
  end()
  expect(page.textContent).toBe('')
})
