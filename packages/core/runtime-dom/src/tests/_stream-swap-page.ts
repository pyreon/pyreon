/**
 * A streamed page with two `<Suspense>` boundaries, each around a text field.
 *
 * `stream-swap-fixture.test.ts` (node) renders it with `renderToStream` and
 * pins the bytes in `fixtures/stream-swap.json`;
 * `hydrate-stream-swap.browser.test.ts` (real Chromium) parses them (their
 * scripts run) and hydrates.
 */
import { h, Suspense } from '@pyreon/core'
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
