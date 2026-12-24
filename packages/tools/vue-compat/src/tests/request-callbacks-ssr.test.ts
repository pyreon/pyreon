/** On a server a callback runs in the request that created it, whoever writes. */
import { type ComponentFn, h } from '@pyreon/core'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { _currentRequest } from '@pyreon/runtime-server/internal'
import { expect, test } from 'vitest'
import { ref, watch, watchEffect, watchSyncEffect } from '../index'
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

test('a watcher that follows on a server runs in its own page', async () => {
  const count = ref(0)
  const seen = await twoPages((report) => void watch(count, report, { flush: 'sync' }), () => count.value++)
  expect(seen).toEqual({ '/anna': ['/anna'], '/ben': ['/ben'] })
})

test('watchSyncEffect', async () => {
  const count = ref(0)
  const seen = await twoPages(
    (report) =>
      void watchSyncEffect(() => {
        void count.value
        report()
      }),
    () => count.value++,
  )
  expect(seen).toEqual({ '/anna': ['/anna', '/anna'], '/ben': ['/ben', '/ben'] })
})

test('watchEffect runs once on a server, in its own page', async () => {
  const count = ref(0)
  const seen = await twoPages(
    (report) =>
      void watchEffect(() => {
        void count.value
        report()
      }),
    () => count.value++,
  )
  expect(seen).toEqual({ '/anna': ['/anna'], '/ben': ['/ben'] })
})

test('any other watcher does not start on a server', async () => {
  const count = ref(0)
  const seen = await twoPages((report) => void watch(count, report), () => count.value++)
  expect(seen).toEqual({ '/anna': [], '/ben': [] })
})
