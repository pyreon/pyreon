/**
 * Renders `guard-page-store-app.ts` (or, with `Bun.argv[4]` = `one-run`,
 * `guard-page-one-run-app.ts`) at `Bun.argv[3]` through `createHandler`
 * (`Bun.argv[2]`: `string` or `stream`) and prints `{ status, body, steps }`
 * as JSON (`steps`: the guard and middleware runs of the one-run app). Run
 * with bun by the `renderGuardStorePage` browser command in
 * `vitest.browser.config.ts`.
 */
import { createHandler } from '@pyreon/server'
import * as storeApp from './guard-page-store-app'
import * as oneRunApp from './guard-page-one-run-app'

const { App, routes } = Bun.argv[4] === 'one-run' ? oneRunApp : storeApp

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
const body = await res.text()
await Bun.write(Bun.stdout, JSON.stringify({ status: res.status, body, steps: oneRunApp.steps }))
