/** On a server a callback runs in the request that created it, whoever writes. */
import { type ComponentFn, h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _currentRequest } from '@pyreon/runtime-server/internal'
import { expect, test } from 'vitest'
import { createEffect, createSignal } from '../index'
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

test('createEffect', async () => {
  const [count, setCount] = createSignal(0)
  const seen = await twoPages(
    (report) =>
      createEffect(() => {
        count()
        report()
      }),
    () => setCount(1),
  )
  expect(seen).toEqual({ '/anna': ['/anna', '/anna'], '/ben': ['/ben', '/ben'] })
})
