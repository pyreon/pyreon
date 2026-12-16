/**
 * Renders the fixture app through `createHandler({ mode: 'stream' })` and
 * prints the response body's chunks as JSON. Run with bun (which resolves the
 * workspace packages to their sources) by the `renderStreamedStorePage`
 * browser command in `vitest.browser.config.ts`.
 */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { ServerPage } from './stream-store-app'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const handler = createHandler({
  App: () => h(RouterView, null),
  routes: [{ path: '/', component: ServerPage }],
  mode: Bun.argv[2] === 'string' ? 'string' : 'stream',
  template: TEMPLATE,
  clientEntry: false,
  middleware: [(ctx) => void (ctx.locals.cspNonce = 'fixture-nonce')],
})

const res = await handler(new Request('http://localhost/'))
const reader = (res.body as ReadableStream<Uint8Array>).getReader()
const decoder = new TextDecoder()
const chunks: string[] = []
for (;;) {
  const { done, value } = await reader.read()
  if (done) break
  chunks.push(decoder.decode(value))
}
await Bun.write(Bun.stdout, JSON.stringify(chunks))
