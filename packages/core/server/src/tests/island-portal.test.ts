/**
 * @vitest-environment happy-dom
 *
 * `<Portal>` in an island (#5434): the server's island markup leaves it out, an
 * island that hydrates mounts it, and a `never` island ships no code for it.
 */
import type { VNodeChild } from '@pyreon/core'
import { createUniqueId, h, Portal } from '@pyreon/core'
import { _IslandIds } from '@pyreon/core/internal'
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { hydrateIslands } from '../client'

const ids: string[] = []

const Field = (): VNodeChild => {
  const id = createUniqueId()
  ids.push(id)
  return h('input', { id })
}

const Dialog = (): VNodeChild =>
  h('section', null, h('i', null, 'a'), h(Portal, null, h('p', { class: 'dialog' }, 'open'), h(Field, null)), h(Field, null))

/** The marker as the server emits it (`portal-server.test.ts` checks that half without a DOM), around the real render. */
const serverPage = async (hydrate: 'load' | 'never') =>
  `<main><pyreon-island data-component="Dialog" data-props="{}" data-hydrate="${hydrate}" data-id-prefix="pyreon-i1-">${await renderToString(
    h(_IslandIds, { prefix: 'pyreon-i1-' }, h(Dialog, null)),
  )}</pyreon-island></main>`

const settle = async (cond: () => boolean) => {
  for (let i = 0; i < 50 && !cond(); i++) await new Promise((r) => setTimeout(r, 10))
}

describe('<Portal> in an island', () => {
  beforeEach(() => {
    ids.length = 0
    document.body.innerHTML = ''
  })

  it('hydrates without a mismatch, mounts the content and keeps the ids', async () => {
    const html = await serverPage('load')
    expect(html).not.toContain('dialog')
    expect(ids).toEqual(['pyreon-i1-1'])
    document.body.innerHTML = html
    const sent = [...document.body.querySelectorAll('section, section *')]
    ids.length = 0
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    const stop = hydrateIslands({ Dialog: async () => ({ default: Dialog }) })
    await settle(() => document.querySelector('.dialog') !== null)
    off()
    expect(mismatches).toEqual([])
    expect(document.querySelector('.dialog')?.parentNode).toBe(document.body)
    expect([...document.body.querySelectorAll('section, section *')]).toEqual(sent)
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe('pyreon-i1-1')
    stop()
    expect(document.querySelector('.dialog')).toBeNull()
  })

  it('stays out of the page in a `never` island', async () => {
    document.body.innerHTML = await serverPage('never')
    const before = document.body.innerHTML
    const stop = hydrateIslands({ Dialog: async () => ({ default: Dialog }) })
    await new Promise((r) => setTimeout(r, 30))
    expect(document.body.innerHTML).toBe(before)
    expect(before).not.toContain('open')
    stop()
  })
})
