/**
 * A `<For>` that is unmounted by one of the rows it builds, in each state the list can be in: after an update that
 * threw (all rows are made again), with another row that throws, and while the rows of the server are taken over.
 * Nothing of it may stay: no node, no row that still follows a signal, no component without its `onUnmount`.
 */
import { For, h, lazy, onUnmount, Suspense, type VNode } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'

const THROWS = 0
const STOPS = -1

let host: HTMLElement

beforeEach(() => {
  setErrorHandler(() => {})
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  host.remove()
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
})

/** A list of components; the row `STOPS` unmounts the page, the row `THROWS` throws. */
function world(first: number[]) {
  const rows = signal(first)
  const text = signal('a')
  const count = { setups: 0, unmounts: 0, reads: 0 }
  const page = { stop: () => {} }
  const Row = (props: { n: number }) => {
    count.setups++
    onUnmount(() => {
      count.unmounts++
    })
    if (props.n === STOPS) page.stop()

    return h('p', null, () => {
      count.reads++

      return `${props.n}${text()}`
    })
  }
  const row = (n: number) => {
    if (n === THROWS) throw new Error('row')

    return h(Row, { n })
  }
  const List = () => h(For, { each: rows, by: (n: number) => n, children: row })
  const set = (next: number[]): void => {
    try {
      rows.set(next)
    } catch {
      // The writer may hear the error of the list; what stays of the page counts here.
    }
  }

  return { count, List, page, set, text }
}

function expectGone({ count, text }: ReturnType<typeof world>): void {
  expect(count.setups).toBeGreaterThan(0)
  expect(count.unmounts, 'each component that was made has ended').toBe(count.setups)
  const { reads } = count
  text.set('b')
  expect(count.reads - reads, 'rows that still follow the signal').toBe(0)
  expect(host.innerHTML).toBe('')
}

describe('a list that one of its rows unmounts', () => {
  it.each([
    ['its first rows', [], [1, STOPS, 2]],
    ['new rows between the others', [1, 2, 3], [1, 4, STOPS, 5, 2, 3]],
    ['only new rows', [1, 2, 3], [4, STOPS, 5]],
    ['a row behind it that throws', [1, 2], [1, STOPS, 4, THROWS, 2]],
    ['a row behind it that throws, all rows new', [1, 2], [4, STOPS, 5, THROWS]],
  ])('%s: everything ends', (_what, first, next) => {
    const w = world(first)
    w.page.stop = mount(h('main', null, h(w.List, null)), host)
    w.set(next)
    expectGone(w)
  })

  it.each([
    ['between the others', [1, 4, THROWS, 5, 2]],
    ['all new', [4, THROWS, 5]],
  ])('in the update after one that threw (%s): everything ends', (_what, fails) => {
    const w = world([1, 2])
    w.page.stop = mount(h('main', null, h(w.List, null)), host)
    w.set(fails)
    w.set([1, STOPS, 2, 6])
    expectGone(w)
  })

  it('unmounted from outside after an update that threw: everything ends', () => {
    const w = world([1, 2])
    const stop = mount(h('main', null, h(w.List, null)), host)
    w.set([1, 4, THROWS, 5, 2])
    stop()
    expectGone(w)
  })

  // The list is the whole content of the late part: its rows stand between the server's markers of that part, which
  // the end of the page takes away.
  type Part = (List: () => unknown) => VNode
  const lates: [string, Part][] = [
    ['a lazy component', (List) => h(Suspense, { fallback: 'wait' }, h(lazy(async () => ({ default: List as () => null })), null))],
    ['an async component', (List) => h((async () => h(List as () => null, null)) as unknown as () => null, null)],
  ]
  const cases = lates.flatMap(([late, part]): [string, string, number[], Part][] => [
    [late, 'in an element', [1, STOPS, 2], (List) => h('main', null, part(List))],
    [late, 'as the whole page', [1, STOPS, 2], part],
    [late, 'with a row behind it that throws', [1, STOPS, THROWS, 2], (List) => h('main', null, part(List))],
  ])

  it.each(cases)('while %s takes over the rows of the server, %s: everything ends', async (_late, _where, items, page) => {
    const onServer = () => h(For, { each: () => items, by: (n: number) => n, children: (n: number) => h('p', null, () => `${n}a`) })
    host.innerHTML = await renderToString(page(onServer))
    expect(host.querySelectorAll('p')).toHaveLength(items.length)
    const w = world(items)
    w.page.stop = hydrateRoot(host, page(w.List))
    expect(w.count.setups, 'the list comes later').toBe(0)
    await vi.waitFor(() => expect(w.count.setups).toBeGreaterThan(1))
    expectGone(w)
  })
})
