// @vitest-environment node
/**
 * The README's `Counter` in a real Node process, which has no `document`: its
 * effect must not run there.
 */
import { fileURLToPath } from 'node:url'
import { runInNode } from '@pyreon/test-utils/server'

it('renders the README example and stays up', { timeout: 60_000 }, async () => {
  const script = fileURLToPath(new URL('./fixtures/readme-server.tsx', import.meta.url))

  expect(await runInNode(script, '@pyreon/react-compat')).toEqual({
    answer: { document: 'undefined', page: expect.stringContaining('<p>Count: 0</p>') },
    status: 0,
    stderr: '',
  })
})
