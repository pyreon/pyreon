// @vitest-environment happy-dom
/** `resetScope('user')`: a title that the old user's page set does not stay in the tab. */
import { h, UserScope } from '@pyreon/core'
import { registerReset, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetBeforeStart, _resetState } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HeadProvider, useHead } from '../index'

const undo: (() => void)[] = []

beforeEach(() => {
  document.title = 'from the document'
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
})

/** A layout that stays, around a page of the user. */
function put(layout?: Parameters<typeof useHead>[0]) {
  const user = signal<string | null>('ada')
  undo.push(registerReset(() => user.set(null)))
  const Page = () => {
    const who = user.peek()
    if (who) useHead({ title: `${who} - Inbox`, meta: [{ name: 'author', content: who }] })

    return h('p', null, who ?? 'sign in')
  }
  const Layout = () => {
    if (layout) useHead(layout)

    return h(UserScope, null, () => h(Page, null))
  }
  const el = document.createElement('div')
  undo.push(mount(h(HeadProvider, null, h(Layout, null)), el))

  return { user, el }
}

describe('the title of the tab after a sign-out', () => {
  // First: the module remembers that a component has.
  it('is left alone when no component has set one', async () => {
    undo.push(mount(h(HeadProvider, null, h('p', null, 'x')), document.createElement('div')))
    const before = document.title
    await resetScope('user')
    expect(document.title).toBe(before)
  })

  it('is empty when the next page sets none', async () => {
    const { el } = put()
    expect(document.title).toBe('ada - Inbox')
    await resetScope('user')
    expect([el.textContent, document.title]).toEqual(['sign in', ''])
    expect(document.head.innerHTML).not.toContain('ada')
  })

  it('is the one of a layout that stays', async () => {
    put({ title: 'Mail', titleTemplate: '%s | App' })
    expect(document.title).toBe('ada - Inbox | App')
    await resetScope('user')
    expect(document.title).toBe('Mail | App')
  })

  it('is the one the next page sets', async () => {
    const { user } = put()
    await resetScope('user')
    user.set('bob')
    undo.push(registerReset(() => user.set('bob')))
    await resetScope('user')
    expect(document.title).toBe('bob - Inbox')
  })

  it("leaves no second one behind: the server writes the page's after the one of the template", async () => {
    document.head.insertAdjacentHTML('beforeend', '<title>ada - Inbox</title><meta name="description">')
    const icon = document.createElement('div')
    icon.innerHTML = '<svg><title>Edit</title><title>two</title></svg>'
    document.body.append(icon)
    undo.push(() => icon.remove())
    // The document of the visitor who is there now.
    await _resetBeforeStart()
    expect(document.head.querySelectorAll('title').length).toBe(2)

    await resetScope('user')
    expect(document.head.querySelectorAll('title').length).toBe(1)
    expect(document.head.innerHTML).not.toContain('ada')
    expect(icon.querySelectorAll('title').length).toBe(2)
  })

  it.each(['before the call', 'in the reset'])('of a layout that cannot show nobody (the user goes %s): it stays, so the reset fails', async (when) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setErrorHandler(() => {})
    const user = signal<{ name: string } | null>({ name: 'ada' })
    const Layout = () => {
      useHead(() => ({ title: `${user()!.name} - Mail` }))

      return h(UserScope, null, 'page')
    }
    undo.push(mount(h(HeadProvider, null, h(Layout, null)), document.createElement('div')))
    if (when === 'before the call') user.set(null)
    else undo.push(registerReset(() => user.set(null)))
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
    expect(document.title).toBe('ada - Mail')
    _resetState().joins = undefined
    vi.restoreAllMocks()
  })
})
