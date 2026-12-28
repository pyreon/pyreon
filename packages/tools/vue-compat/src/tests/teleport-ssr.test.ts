/** @vitest-environment node */
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { Teleport } from '../index'

// The target is looked up with a selector, which needs a document.
it('<Teleport> on the server renders nothing', async () => {
  expect(typeof document).toBe('undefined')
  expect(await renderToString(h('main', null, h(Teleport, { to: 'body' }, 'dialog'), 'page'))).toBe('<main>page</main>')
})
