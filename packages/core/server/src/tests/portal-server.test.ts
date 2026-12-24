/**
 * A page and an island whose dialog is open on first render (#5434), served
 * without a DOM: the `<Portal>` leaves nothing in the response.
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Portal } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { createHandler } from '../handler'
import { island } from '../island'

const Page: ComponentFn = () =>
  h('section', null, h('i', null, 'a'), h(Portal, { target: () => document.body }, h('p', null, 'dialog')), h('b', null, 'c'))

describe('<Portal> in a server response', () => {
  it.each(['string', 'stream'] as const)('createHandler, %s mode', async (mode) => {
    const handler = createHandler({ App: () => h(RouterView, null), routes: [{ path: '/', component: Page }], mode })
    const res = await handler(new Request('http://localhost/'))
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toContain('<section><i>a</i><b>c</b></section>')
    expect(html).not.toContain('dialog')
  })

  it.each(['load', 'never'] as const)('a `%s` island', async (hydrate) => {
    const html = await renderToString(h(island(async () => ({ default: Page }), { name: 'Page', hydrate }), null))
    expect(html).toContain('><section><i>a</i><b>c</b></section></pyreon-island>')
  })
})
