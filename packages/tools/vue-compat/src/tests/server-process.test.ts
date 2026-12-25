// @vitest-environment node
/**
 * A component in a real Node process, which has no `document`: its mounted hook and post-flush watcher
 * must not run there.
 */
import { fileURLToPath } from 'node:url'
import { runInNode } from '@pyreon/test-utils/server'

it('renders a counter that writes the page title, and stays up', { timeout: 60_000 }, async () => {
  const script = fileURLToPath(new URL('./fixtures/counter-server.tsx', import.meta.url))

  expect(await runInNode(script, '@pyreon/vue-compat')).toEqual({
    answer: { document: 'undefined', page: expect.stringMatching(/<p>Count: (<!--.*?-->)*0/) },
    status: 0,
    stderr: '',
  })
})
