// @vitest-environment node
/**
 * Pins what `renderToStream` writes for a page with two late `<Suspense>`
 * boundaries in `fixtures/stream-swap.json`, which the real-Chromium test
 * (`hydrate-stream-swap.browser.test.ts`) parses. A stale fixture fails this
 * test; regenerate it with `vitest -u` (a file snapshot).
 */
import { renderToStream } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { streamSwapPage } from './_stream-swap-page'

it('the pinned stream is what the renderer writes now', async () => {
  // The second field waits for the first, so the order of the swaps is fixed.
  let firstDone = (): void => {}
  const first = new Promise<void>((resolve) => (firstDone = resolve))
  const wait = async (name: string): Promise<void> => {
    if (name === 'second') await first
    await new Promise((r) => setTimeout(r, 1))
    if (name === 'first') firstDone()
  }

  let stream = ''
  const reader = renderToStream(streamSwapPage(wait) as never).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    stream += value
  }
  // Both fields came late: their fallbacks went out, then one swap each.
  expect(stream).toContain('<i>loading first</i>')
  expect(stream).toContain('<i>loading second</i>')
  expect(stream.match(/<script>__NS\("/g)).toHaveLength(2)
  await expect(`${JSON.stringify({ stream }, null, 2)}\n`).toMatchFileSnapshot('./fixtures/stream-swap.json')
})
