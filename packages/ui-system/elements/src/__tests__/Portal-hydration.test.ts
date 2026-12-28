import { h } from '@pyreon/core'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it } from 'vitest'
import { Portal } from '../Portal'

/**
 * The wrapper element belongs to the core Portal's content. When this component
 * appended it itself, hydration took it for a leftover server node, removed it
 * and left the content in a detached element (#5434).
 */
describe('Portal on the server and in hydration', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  const page = (location?: HTMLElement) => [
    h('main', null, h(Portal, { DOMLocation: location as HTMLElement, tag: 'aside', children: h('p', null, 'dialog') })),
    h('div', { id: 'modals' }, () => 'own'),
  ]

  it.each([
    ['document.body, when the body hydrates', false],
    ['a DOMLocation inside the page', true],
  ])('renders into %s', async (_name, inside) => {
    const html = await renderToString(h('div', null, ...page()))
    expect(html).toBe('<div><main></main><div id="modals">own</div></div>')
    document.body.innerHTML = html
    const modals = document.getElementById('modals') as HTMLElement
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const dispose = hydrateRoot(document.body, h('div', null, ...page(inside ? modals : undefined)))
    off()
    expect(mismatches).toEqual([])
    expect(document.getElementById('modals')).toBe(modals)
    const wrapper = document.querySelector('aside')
    expect(wrapper?.textContent).toBe('dialog')
    expect(wrapper?.parentNode).toBe(inside ? modals : document.body)
    dispose()
    expect(document.querySelector('aside')).toBeNull()
  })
})
