/** @vitest-environment node */
import { _rp, h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { Portal } from '../index'

// Solid's <Portal> renders nothing on the server. It used to read `document` there.
it.each([{}, { useShadow: true }, { isSVG: true }])('<Portal> on the server renders nothing: %o', async (props) => {
  expect(typeof document).toBe('undefined')
  const page = h('main', null, h(Portal, { ...props, children: 'dialog' }), 'page')
  expect(await renderToString(page)).toBe('<main>page</main>')
})

it('<Portal> does not read a compiled `mount` on the server', async () => {
  // `mount={document.getElementById('x')}` compiles to `_rp(() => …)`.
  const mount = _rp(() => document.getElementById('x')) as unknown as Element
  expect(await renderToString(h('main', null, h(Portal, { mount, children: 'dialog' }), 'page'))).toBe('<main>page</main>')
})
