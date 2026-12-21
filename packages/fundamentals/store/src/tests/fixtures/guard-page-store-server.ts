/**
 * Renders `guard-page-store-app.ts` at `Bun.argv[3]` through `createHandler`
 * (`Bun.argv[2]`: `string` or `stream`) and prints `{ status, body }` as
 * JSON. Run with bun by the `renderGuardStorePage` browser command in
 * `vitest.browser.config.ts`.
 */
import { createHandler } from '@pyreon/server'
import { App, routes } from './guard-page-store-app'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const handler = createHandler({
  App,
  routes,
  mode: Bun.argv[2] === 'string' ? 'string' : 'stream',
  template: TEMPLATE,
  clientEntry: false,
})
const res = await handler(new Request(`http://localhost${Bun.argv[3] ?? '/s'}`))
await Bun.write(Bun.stdout, JSON.stringify({ status: res.status, body: await res.text() }))
