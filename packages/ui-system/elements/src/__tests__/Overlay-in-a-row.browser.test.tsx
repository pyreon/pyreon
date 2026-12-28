/**
 * Real-Chromium regression lock: an `<Overlay>` in an element of a `.map()` row opens and shows its layer.
 *
 * `useOverlay` reads its own signals in its setup. An element whose component has a child that is a function is built
 * at once, inside the run of the list. The list followed those reads, so opening the overlay built the row anew, with a
 * closed one. The rows below are what the compiler emits for
 * `{ids.map((id) => <p id={id}><Overlay trigger={…}>{(p) => …}</Overlay></p>)}`: this suite does not run the compiler.
 */
import { query } from '@pyreon/test-utils'
import { h, type VNodeChild } from '@pyreon/core'
import { _mountChild, _mountSlot, _tpl } from '@pyreon/runtime-dom'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { Overlay } from '../Overlay'

type Given = Record<string, unknown>

const row = (id: string) =>
  _tpl('<p data-pyreon-hole></p>', (root) => {
    root.id = id

    return _mountChild(
      h(Overlay as never, {
        trigger: (p: Given) => h('button', { type: 'button', ref: p.ref }, 'menu'),
        children: (p: Given) => h('b', { class: 'layer', ref: p.ref }, `layer ${id}`),
      }),
      root,
      null,
    )
  })

const list = (ids: string[]) =>
  _tpl('<main><!></main>', (root) =>
    _mountSlot(() => ids.map(row) as unknown as VNodeChild, root, root.firstChild!, true),
  )

describe('Overlay in a row of a list', () => {
  it('shows its layer on a click, and closes on the next one', async () => {
    const { container, unmount } = mountInBrowser(list(['x', 'y']) as never)
    await flush()
    const button = query<HTMLElement>(container, '#y button')
    button.click()
    await flush()
    expect(document.querySelector('.layer')?.textContent).toBe('layer y')
    expect(container.querySelector('#y button')).toBe(button)

    button.click()
    await flush()
    expect(document.querySelector('.layer')).toBeNull()
    unmount()
  })
})
