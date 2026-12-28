// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { type ComponentFn, h } from '@pyreon/core'
import { lateRequests, runInNode, serverRenderers } from '../server'

describe('@pyreon/test-utils/server', () => {
  it.each(serverRenderers((type, props) => h(type, props)))('renders the whole answer: %s', async (_name, render) => {
    const Page: ComponentFn = () => h('p', null, 'page')

    expect(await render(Page)).toContain('<p>page</p>')
  })

  it.each(lateRequests)('renders the late content once before it resolves: %s', async (_name, run) => {
    const content = vi.fn(() => h('p', null, 'late'))
    await run(content)

    expect(content).toHaveBeenCalledTimes(1)
  })

  it('runs a script with its chunks in a Node process', { timeout: 60_000 }, async () => {
    const script = fileURLToPath(new URL('./fixtures/node-script.ts', import.meta.url))

    expect(await runInNode(script)).toEqual({ answer: { chunk: 'loaded', window: 'undefined' }, status: 0, stderr: '' })
  })
})
