/**
 * Streamed pages with `<Suspense>` boundaries: two around a text field each, and one
 * that arrives in the middle of a list.
 *
 * `stream-swap-fixture.test.ts` (node) renders them with `renderToStream` and
 * pins the bytes in `fixtures/stream-swap.json`;
 * `hydrate-stream-swap.browser.test.ts` (real Chromium) parses them (their
 * scripts run) and hydrates.
 */
import { For, h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'

const field = (name: string): VNodeChild => h('label', null, `${name}: `, h('input', { name }))

/** `wait(name)` holds a field back on the server; in the browser it renders at once, as after its data arrived. */
export function streamSwapPage(wait?: (name: string) => Promise<void>): VNodeChild {
  const boundary = (name: string): VNodeChild => {
    const Late = async (): Promise<VNodeChild> => {
      await wait?.(name)

      return field(name)
    }
    const Field = (wait === undefined ? () => field(name) : Late) as ComponentFn

    return h(Suspense, { fallback: h('i', null, `loading ${name}`) }, h(Field, null))
  }

  return h('main', null, boundary('first'), boundary('second'))
}

/**
 * A boundary in front of a list whose cells have to be waited for. `wait('data')` holds the
 * content of the boundary back on the server, `wait('cell 1')` a cell; `onCell` runs in the
 * browser when a cell is on the page.
 */
export function streamSwapList(wait?: (name: string) => Promise<void>, onCell?: () => void): VNodeChild {
  const later = (name: string, content: () => VNodeChild): VNodeChild =>
    h((async () => {
      await wait?.(name)

      return content()
    }) as unknown as ComponentFn, null)

  return h(
    'main',
    null,
    h(Suspense, { fallback: h('i', null, 'loading') }, later('data', () => h('b', null, 'data'))),
    h(
      'ul',
      null,
      h(For<number>, {
        each: [0, 1, 2],
        by: (id) => id,
        children: (id) => h('li', null, later(`cell ${id}`, () => h('span', { ref: (el: unknown) => void (el && onCell?.()) }, `row ${id}`))),
      }),
    ),
  )
}
