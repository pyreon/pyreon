/**
 * Real-Chromium lock for #5434 (the full list of shapes, with the real server
 * renderer and compiler, is in `hydrate-portal.test.tsx`). `renderToString` does
 * not run in the page, so SERVER_HTML is exactly what it emits for this tree: a
 * page whose dialogs are open on first render.
 */
import { createUniqueId, Fragment, h, Portal, Show } from '@pyreon/core'
import { _resetIdCounter } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

const SERVER_HTML =
  '<main><h1>title</h1><!--$--><!--/$--><input id="pyreon-1" /><!--$--><!--/$--><button>close</button></main>'

describe('hydrating a page with an open <Portal> (real Chromium)', () => {
  it('keeps the server nodes, mounts the dialogs in their targets and removes them', () => {
    const open = signal(true)
    let field = ''
    let clicks = 0
    const Field = () => {
      field = createUniqueId()
      return h('input', { id: field })
    }
    const own = document.createElement('aside')
    const view = h(
      'main',
      null,
      h('h1', null, 'title'),
      () => (open() ? h(Portal, null, h('dialog', { open: true }, h(Field, null))) : null),
      h(Field, null),
      h(Show, { when: () => open() }, h(Portal, { target: () => own }, h('button', { onClick: () => clicks++ }, 'ok'))),
      h('button', { onClick: () => open.set(false) }, 'close'),
    )

    const host = document.createElement('div')
    host.innerHTML = SERVER_HTML
    document.body.append(host, own)
    const sent = [...host.querySelectorAll('*')]
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    _resetIdCounter()
    const dispose = hydrateRoot(host, view)
    off()

    expect(mismatches).toEqual([])
    // The page's field ran last; the dialog's own field did not shift its id.
    expect(field).toBe('pyreon-1')
    expect([...host.querySelectorAll('*')]).toEqual(sent)
    const dialog = document.querySelector('dialog')
    expect(dialog?.parentNode).toBe(document.body)
    own.querySelector('button')?.click()
    expect(clicks).toBe(1)

    host.querySelector('button')?.click()
    expect(document.querySelector('dialog')).toBeNull()
    expect(own.childNodes).toHaveLength(0)
    expect([...host.querySelectorAll('*')]).toEqual(sent)

    dispose()
    host.remove()
    own.remove()
  })

  it('mounts into an element of the page that hydrates', () => {
    const host = document.createElement('div')
    host.innerHTML = '<main><!--$--><!--/$--></main><div id="modals"></div>'
    document.body.append(host)
    const modals = host.querySelector('#modals')
    const open = signal(true)
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const dispose = hydrateRoot(
      host,
      h(
        Fragment,
        null,
        h('main', null, () => (open() ? h(Portal, { target: () => document.getElementById('modals') }, h('p', null, 'dialog')) : null)),
        h('div', { id: 'modals' }),
      ),
    )
    off()

    expect(mismatches).toEqual([])
    expect(host.querySelector('#modals')).toBe(modals)
    expect(modals?.querySelector('p')?.textContent).toBe('dialog')
    open.set(false)
    expect(modals?.querySelector('p')).toBeNull()
    dispose()
    host.remove()
  })
})
