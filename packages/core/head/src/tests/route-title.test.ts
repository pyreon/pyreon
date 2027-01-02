/**
 * The head's side of the title of a route: what it does with a title that a view says (`retitle`). `@pyreon/router` has the
 * other side (`route-titles.test.ts`), and `@pyreon/server` tests both together.
 */
import { h, provide } from '@pyreon/core'
import { _HiddenPart, type _TitleEntry } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HeadEntry } from '../context'
import type { HeadContextValue, UseHeadInput } from '../index'
import { createHeadContext, HeadProvider, useHead } from '../index'

let undo: (() => void)[] = []

afterEach(async () => {
  for (const leave of undo.splice(0)) leave()
  // A head that nobody uses any more is forgotten a moment later.
  await Promise.resolve()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.head.innerHTML = ''
})

const titled = (title?: string, more: Partial<_TitleEntry> = {}): _TitleEntry => ({
  tags: title === undefined ? [] : [{ tag: 'title', key: 'title', children: title }],
  ...more,
})

/** An app whose layout says `input`, and its head. */
function layout(input: UseHeadInput, context: HeadContextValue = createHeadContext()): HeadContextValue {
  const Layout = () => {
    useHead(input)

    return null
  }
  undo.push(mount(h(HeadProvider, { context }, h(Layout, null)), document.createElement('div')))

  return context
}

/** Somebody below the layout of `head`, until the test ends. */
function below(head: HeadContextValue): symbol {
  const id = Symbol()
  undo.unshift(() => head.remove(id))

  return id
}

/** A view: what it gives back says the title of its page. */
function viewOf(head: HeadContextValue): (entry: HeadEntry) => void {
  const id = below(head)

  return (entry) => head.retitle!(id, entry)
}

describe('a view says the title of its page', () => {
  it('it counts more than what was said before, `titleTemplate` applies, and nothing else is written', () => {
    const head = layout({ title: 'Site', titleTemplate: '%s | Acme', meta: [{ name: 'description', content: 'one' }] })
    expect(document.title).toBe('Site | Acme')
    document.head.querySelector('meta')!.content = 'changed'
    viewOf(head)(titled('Orders'))
    expect([document.title, document.head.querySelector('meta')!.content]).toEqual(['Orders | Acme', 'changed'])
  })

  it('a page without a title: the one of the layout counts, and without that the tab keeps its title', async () => {
    const say = viewOf(layout({ title: 'Site' }))
    say(titled('Orders'))
    say(titled())
    expect(document.title).toBe('Site')
    for (const leave of undo.splice(0)) leave()
    await Promise.resolve()
    viewOf(layout({ titleTemplate: '%s' }))(titled())
    expect(document.title).toBe('Site')
  })

  it('a title without a text empties it', () => {
    const head = layout({ title: 'Site' })
    viewOf(head)({ tags: [{ tag: 'title', key: 'title' }] })
    expect(document.title).toBe('')
  })

  it('one that it adds is written when it asks for that', () => {
    const head = layout({ title: 'Site' })
    head.add(below(head), titled('Orders'))
    expect(document.title).toBe('Site')
    head.sync!()
    expect(document.title).toBe('Orders')
  })

  it('a head that an app has written itself, and that does not say which title counts, takes no title alone', () => {
    const { titleNow: _, ...context } = createHeadContext()
    const head = layout({ title: 'Site' }, context)
    expect([typeof head.sync, head.retitle]).toEqual(['function', undefined])
  })

  it('the same title is not written again', () => {
    const say = viewOf(layout({ titleTemplate: '%s' }))
    say(titled('Orders'))
    const write = vi.spyOn(document, 'title', 'set')
    say(titled('Orders'))
    expect(write).not.toHaveBeenCalled()
    say(titled('Help'))
    expect(write.mock.calls).toEqual([['Help']])
  })

  it('a `titleTemplate` that is a function is followed, until there is no document any more', () => {
    const unread = signal(1)
    const head = layout({ titleTemplate: (title) => `(${unread()}) ${title}` })
    viewOf(head)(titled('Inbox'))
    expect(document.title).toBe('(1) Inbox')
    unread.set(2)
    expect(document.title).toBe('(2) Inbox')
    vi.stubGlobal('document', undefined)
    unread.set(3)
    vi.unstubAllGlobals()
    expect(document.title).toBe('(2) Inbox')
  })

  it('a head that waits for the page writes it when the wait ends', () => {
    const head = layout({ title: 'Site' })
    head.waits = true
    viewOf(head)(titled('Orders'))
    expect(document.title).toBe('Site')
    const write = head.waits as unknown as () => void
    head.waits = undefined
    write()
    expect(document.title).toBe('Orders')
  })

  it('of two heads the last one that has a title counts', () => {
    const first = layout({ title: 'One' })
    layout({ title: 'Two' })
    viewOf(first)(titled('Orders'))
    expect(document.title).toBe('Two')
    undo.pop()!()
    expect(document.title).toBe('Orders')
  })

  it('a title and a template in a tab that is not open do not count', () => {
    const isOut = () => true
    const head = layout({ title: 'Site' })
    head.add(below(head), { tags: [{ tag: 'title', key: 'title', children: 'hidden' }], titleTemplate: 'hidden %s', isOut })
    viewOf(head)(titled('hidden, too', { isOut }))
    expect(document.title).toBe('Site')
    expect(head.resolve().map(({ children }) => children)).toEqual(['Site'])
  })
})

it('what a component in a tab says counts while the tab is open', () => {
  const isOut = signal(true)
  const Page = () => {
    useHead({ title: 'Tab' })

    return null
  }
  const Tab = () => {
    provide(_HiddenPart, isOut)

    return h(Page, null)
  }
  const head = layout({ title: 'Site' })
  undo.push(mount(h(HeadProvider, { context: head }, h(Tab, null)), document.createElement('div')))
  expect(document.title).toBe('Site')
  isOut.set(false)
  expect(document.title).toBe('Tab')
})

it('in development a title that has the text of the template already is named once, with its route', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const head = layout({ titleTemplate: '%s | Acme' })
  const entry: _TitleEntry = { tags: [{ tag: 'title', key: 'title', children: 'Pricing | Acme', route: '/pricing' }] }
  viewOf(head)({ tags: [{ tag: 'title', key: 'title', children: 'Orders', route: '/orders' }] })
  viewOf(head)(entry)
  viewOf(head)(entry)
  expect(warn.mock.calls.map(([text]) => String(text).includes('"/pricing"'))).toEqual([true])
})
