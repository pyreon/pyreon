// @vitest-environment node
/**
 * #5011 through zero: `ssr: { mode: 'stream' }` (and a hand-built
 * `createServer({ config: { mode: 'ssr' } })`, which streams by default)
 * dropped every `useHead()` from `<head>`, while the buffered mode had it.
 * Also covers ISR in front of a streamed handler: the cache stores the
 * streamed document, head included, and a HIT serves it.
 */
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { createServer } from '../entry-server'

function Page() {
  useHead({ title: 'Zero stream', meta: [{ name: 'description', content: 'zero-desc' }] })
  return h('p', null, 'page')
}

const routes = [{ path: '/', component: Page }]
const headOf = (html: string): string => html.slice(0, html.indexOf('</head>'))

describe('zero: useHead() in a streamed page', () => {
  it('ssr: { mode: "stream" } writes the head into <head>', async () => {
    const handler = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' } } })
    const html = await (await handler(new Request('http://localhost/'))).text()
    expect(headOf(html)).toContain('<title>Zero stream</title>')
    expect(headOf(html)).toContain('content="zero-desc"')
  })

  it('a hand-built mode: "ssr" config (streams by default) writes it too', async () => {
    const handler = createServer({ routes, config: { mode: 'ssr' } })
    const html = await (await handler(new Request('http://localhost/'))).text()
    expect(headOf(html)).toContain('<title>Zero stream</title>')
  })

  it('ISR in front of a streamed handler caches the head with the page', async () => {
    const handler = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 }, ssr: { mode: 'stream' } } })
    for (const expected of ['MISS', 'HIT']) {
      const res = await handler(new Request('http://localhost/'))
      expect(res.headers.get('x-isr-cache')).toBe(expected)
      expect(headOf(await res.text())).toContain('<title>Zero stream</title>')
    }
  })
})
