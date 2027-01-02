/**
 * On a server nothing of this layer runs a second time: a memo, a render effect
 * and a computed run once, while their page renders, and an effect not at all,
 * also when another page writes the signal. That a callback which does run
 * again stays in its own request is shown by `request-callbacks.test.ts` of
 * `@pyreon/runtime-server`.
 */
import { type ComponentFn, h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _currentRequest } from '@pyreon/runtime-server/internal'
import { expect, test } from 'vitest'
import { createComputed, createEffect, createMemo, createRenderEffect, createSignal } from '../index'
import { jsx } from '../jsx-runtime'

const tick = (ms = 2) => new Promise((resolve) => setTimeout(resolve, ms))

/** What `watch` reports in two pages that overlap, when the second one calls `write`. */
async function twoPages(watch: (report: () => void) => void, write: () => void) {
  const seen: Record<string, string[]> = { '/anna': [], '/ben': [] }
  const page = (path: string) => {
    const Reader = () => {
      watch(() => seen[path]!.push(new URL(_currentRequest()!.url).pathname))
      return null
    }
    const Wait = (async () => {
      await tick()
      if (path === '/ben') write()
      await tick()

      return null
    }) as unknown as ComponentFn

    return runWithRequestContext(() => renderToString(h('div', null, jsx(Reader, {}), h(Wait, null))), {
      request: new Request(`http://localhost${path}`),
    })
  }
  await Promise.all([page('/anna'), page('/ben')])

  return seen
}

const runsOnce: Record<string, (fn: () => void) => unknown> = { createComputed, createMemo, createRenderEffect }

for (const [name, run] of Object.entries(runsOnce)) {
  test(`${name} runs once on a server, in its own page`, async () => {
    const [count, setCount] = createSignal(0)
    const seen = await twoPages(
      (report) =>
        void run(() => {
          count()
          report()
        }),
      () => setCount(1),
    )
    expect(seen).toEqual({ '/anna': ['/anna'], '/ben': ['/ben'] })
  })
}

test('createEffect does not run on a server', async () => {
  const [count, setCount] = createSignal(0)
  const seen = await twoPages(
    (report) =>
      createEffect(() => {
        count()
        report()
      }),
    () => setCount(1),
  )
  expect(seen).toEqual({ '/anna': [], '/ben': [] })
})
