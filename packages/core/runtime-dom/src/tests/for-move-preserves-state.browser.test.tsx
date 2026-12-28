/**
 * Keyed reorders move rows with the DOM's state-preserving `moveBefore`
 * (`moveNode` in nodes.ts), so a moved row keeps focus — a plain
 * `insertBefore` removes the node first, which blurs it. happy-dom has no
 * `moveBefore` and takes the `insertBefore` fallback. The suite also runs in
 * WebKit and Firefox (`vitest.browser.engines.config.ts`); WebKit does not ship
 * `moveBefore` yet, so the focus specs run only where it exists, and Chromium is
 * pinned to have it so the specs can never all skip silently.
 */
import { For, h, lazy } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { describe, expect, it } from 'vitest'
import { server } from 'vitest/browser'

const hasMoveBefore = typeof (Element.prototype as { moveBefore?: unknown }).moveBefore === 'function'

describe('<For> moves keep row state (real Chromium)', () => {
  it.runIf(server.browser === 'chromium')('Chromium has moveBefore (otherwise these specs prove nothing)', () => {
    expect(hasMoveBefore).toBe(true)
  })

  it.runIf(hasMoveBefore)('a focused input in a moved row stays focused through a swap', () => {
    const ids = signal([1, 2, 3, 4, 5, 6])
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = mount(
      h('ul', null, h(For, { each: ids, by: (id: number) => id, children: (id: number) => h('li', null, h('input', { id: `in-${id}` })) })),
      host,
    )
    const input = query<HTMLInputElement>(host, '#in-2')
    input.focus()
    expect(document.activeElement).toBe(input)
    ids.set([1, 5, 3, 4, 2, 6]) // swap 2 and 5
    expect([...host.querySelectorAll('input')].map((i) => i.id)).toEqual(['in-1', 'in-5', 'in-3', 'in-4', 'in-2', 'in-6'])
    expect(host.querySelector('#in-2')).toBe(input)
    expect(document.activeElement).toBe(input)
    ids.set([...ids()].reverse()) // a full reorder through the LIS path
    expect(document.activeElement).toBe(input)
    dispose()
    host.remove()
  })

  it.runIf(hasMoveBefore)('a keyed .map accessor keeps focus the same way', () => {
    const ids = signal([1, 2, 3, 4])
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dispose = mount(h('ul', null, () => ids().map((id) => h('li', { key: id }, h('input', { id: `k-${id}` })))), host)
    const input = query<HTMLInputElement>(host, '#k-1')
    input.focus()
    ids.set([2, 3, 4, 1]) // the LIS keeps 2,3,4 and moves 1
    expect(host.querySelector('#k-1')).toBe(input)
    expect(document.activeElement).toBe(input)
    dispose()
    host.remove()
  })

  it.runIf(hasMoveBefore)('a hydrated row whose chunk came late keeps focus, before and after it came', async () => {
    const row = (n: number) => `<!--k:${n}--><!--$--><input id="lazy-${n}" /><!--/$-->`
    const host = document.createElement('div')
    document.body.appendChild(host)
    // What `renderToString` writes for this list.
    host.innerHTML = `<ul><!--pyreon-for-->${row(1)}${row(2)}${row(3)}<!--/pyreon-for--></ul>`
    const Field = (props: { n: number }) => h('input', { id: `lazy-${props.n}` })
    let arrive = (_chunk: { default: typeof Field }) => {}
    const Late = lazy<{ n: number }>(() => new Promise((done) => (arrive = done)))
    const ids = signal([1, 2, 3])
    const dispose = hydrateRoot(
      host,
      h('ul', null, h(For, { each: ids, by: (n: number) => n, children: (n: number) => h(Late, { n }) })),
    )
    const input = query<HTMLInputElement>(host, '#lazy-1')
    input.focus()
    const order = () => [...host.querySelectorAll('input')].map((el) => el.id.slice(5)).join()

    ids.set([2, 1, 3])
    arrive({ default: Field })
    await Late.preload()
    for (const next of [[2, 1, 3], [3, 2, 1], [1, 3, 2]]) {
      ids.set(next)
      expect(order()).toBe(next.join())
      expect(document.activeElement).toBe(input)
    }
    dispose()
    host.remove()
  })
})
