/**
 * A `<For>` row whose content hydrates after the walk: a `lazy()` waits for its
 * chunk while the server's nodes stay. The list keeps the last node of each row
 * to move it, and the late hydration takes the server's markers away, so that
 * node must not be one of them. It was: every move of such a row ran forever.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, For, Fragment, h, lazy, Show, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'

type RowProps = { n: number }

const Cell: ComponentFn<RowProps> = (props) => h('p', { id: `row${props.n}` }, `row ${props.n}`)
const Two: ComponentFn<RowProps> = (props) => h(Fragment, null, h(Cell, { n: props.n }), h('i', null, 'and'))

type Late = ComponentFn<RowProps>

const SHAPES: [string, (Row: Late, n: number) => VNodeChild][] = [
  ['the lazy component', (Row, n) => h(Row, { n })],
  ['an element, then the lazy one', (Row, n) => h(Fragment, null, h('b', null, 'no '), h(Row, { n }))],
  ['the lazy one, then text', (Row, n) => h(Fragment, null, h(Row, { n }), 'text')],
  ['a component around it', (Row, n) => h(() => h(Row, { n }), null)],
  ['two of them', (Row, n) => h(Fragment, null, h(Row, { n }), h(Row, { n: n + 10 }))],
  ['<Show> around it', (Row, n) => h(Show, { when: () => true }, h(Row, { n }))],
  ['<Suspense> around it', (Row, n) => h(Suspense, { fallback: 'wait' }, h(Row, { n }))],
  ['<ErrorBoundary> around it', (Row, n) => h(ErrorBoundary, { fallback: () => 'no' }, h(Row, { n }))],
  ['an inner list that ends with it', (Row, n) => h(For, { each: () => [n], by: (x: number) => x, children: (x: number) => h(Row, { n: x }) } as never)],
]

const ORDERS = [
  [1, 3, 2],
  [2, 1, 3],
  [2, 3, 1],
  [3, 1, 2],
  [3, 2, 1],
]

const page = (Row: Late, row: (typeof SHAPES)[number][1], list: () => number[]) =>
  h(
    'main',
    null,
    h('u', null, 'before'),
    h(For, { each: list, by: (n: number) => n, children: (n: number) => row(Row, n) } as never),
    h('u', null, 'behind'),
  )

const settled = () => new Promise<void>((done) => setTimeout(done, 0))

/** What is on the page, without the markers. */
const shown = (host: Element) => host.innerHTML.replace(/<!--.*?-->/g, '')

/** The same page mounted in a browser with this list. */
function fresh(content: Late, row: (typeof SHAPES)[number][1], list: number[]): string {
  const host = document.createElement('div')
  const stop = mount(page(content, row, () => list), host)
  const html = shown(host)
  stop()

  return html
}

/** The server's page, hydrated while the chunk of the rows is still on its way. */
async function hydrated(content: Late, row: (typeof SHAPES)[number][1]) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const Loaded = lazy<RowProps>(async () => ({ default: content }))
  host.innerHTML = await renderToString(page(Loaded, row, () => [1, 2, 3]))
  let arrive = (_chunk: { default: Late }) => {}
  const Row = lazy<RowProps>(() => new Promise((done) => (arrive = done)))
  const list = signal([1, 2, 3])
  const stop = hydrateRoot(host, page(Row, row, () => list()))

  return {
    host,
    list,
    stop,
    arrive: () => {
      arrive({ default: content })
      return settled()
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe.each(SHAPES)('a row that hydrates late: %s', (_name, row) => {
  for (const content of [Cell, Two]) {
    it(`moves as a whole, before and after it arrived (${content === Cell ? 'one element' : 'two'})`, async () => {
      for (const order of ORDERS) {
        for (const early of [[1, 2, 3], ...ORDERS]) {
          const app = await hydrated(content, row)
          const nodes = [1, 2, 3].map((n) => app.host.querySelector(`#row${n}`))
          app.list.set(early)
          await app.arrive()
          expect(shown(app.host)).toBe(fresh(content, row, early))
          app.list.set(order)
          expect(shown(app.host)).toBe(fresh(content, row, order))
          for (const n of [1, 2, 3]) expect(app.host.querySelector(`#row${n}`) === nodes[n - 1]).toBe(true)
          app.stop()
        }
      }
    })
  }

  it('leaves as a whole, before and after it arrived', async () => {
    for (const early of [true, false]) {
      const app = await hydrated(Two, row)
      if (early) app.list.set([3, 1])
      await app.arrive()
      app.list.set([3, 1])
      expect(shown(app.host)).toBe(fresh(Two, row, [3, 1]))
      app.list.set([4, 1])
      await settled()
      expect(shown(app.host)).toBe(fresh(Two, row, [4, 1]))
      app.list.set([])
      expect(shown(app.host)).toBe(fresh(Two, row, []))
      app.stop()
      expect(app.host.innerHTML).toBe('')
    }
  })
})
