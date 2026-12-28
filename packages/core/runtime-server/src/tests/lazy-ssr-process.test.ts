// @vitest-environment node
/**
 * The top-level code of a lazy chunk belongs to the process, not to the request
 * that shows the chunk first: on Node a module evaluates in the async context
 * of its first importer, and an effect made there would end with that request.
 */
import { fileURLToPath } from 'node:url'
import { runInNode } from '@pyreon/test-utils/server'

it('a chunk that the first request loads still follows its signals in the second', { timeout: 60_000 }, async () => {
  const script = fileURLToPath(new URL('./fixtures/lazy-server.ts', import.meta.url))

  expect(await runInNode(script)).toEqual({
    answer: {
      first: expect.stringContaining('<p>twice 2</p>'),
      second: expect.stringContaining('<p>twice 10</p>'),
      seen: [2, 10],
    },
    status: 0,
    stderr: '',
  })
})
