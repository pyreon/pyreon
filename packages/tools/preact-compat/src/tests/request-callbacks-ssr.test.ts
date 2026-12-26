/** On a server a callback runs in the request that created it, whoever writes. */
import { type ComponentFn, h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _currentRequest } from '@pyreon/runtime-server/internal'
import { expect, test } from 'vitest'
import { effect, signal } from '../signals'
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

test('effect of the signals', async () => {
  const count = signal(0)
  const seen = await twoPages(
    (report) =>
      void effect(() => {
        void count.value
        report()
      }),
    () => count.value++,
  )
  expect(seen).toEqual({ '/anna': ['/anna', '/anna'], '/ben': ['/ben', '/ben'] })
})
