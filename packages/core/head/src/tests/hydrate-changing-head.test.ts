/**
 * Hydration keeps every tag the server wrote, also when a component above the page gives
 * `useHead` a function. That one used to write the head at setup, before the page inside it
 * had registered: the page's tags looked stale, were removed and written again, and an
 * inline script that is written again runs again.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderWithHead } from '../ssr'
import { expect, it, vi } from 'vitest'
import { HeadProvider, useHead } from '../index'

const author = signal('one')

const Page = () => {
  useHead({ title: 'Page', script: [{ children: 'run()' }] })
  return null
}

const Layout = () => {
  useHead(() => ({ meta: [{ name: 'author', content: author() }] }))
  return h(Page, null)
}

it('hydration keeps every tag the server wrote, also next to one that can change', async () => {
  const { html, head } = await renderWithHead(h(Layout, null))
  document.head.innerHTML = head
  const written = [...document.head.children]
  expect(written.map((el) => el.localName).sort()).toEqual(['meta', 'script', 'title'])

  const root = document.createElement('div')
  root.innerHTML = html
  hydrateRoot(root, h(HeadProvider, null, h(Layout, null)))
  // The same elements, not equal ones.
  expect(written.map((el) => el.isConnected)).toEqual([true, true, true])
  expect(document.head.children).toHaveLength(3)

  author.set('two')
  expect(document.head.querySelector('meta')!.getAttribute('content')).toBe('two')
})

it('a mounted page has its head, and a change before the mount counts', () => {
  document.head.innerHTML = '<title></title>'
  author.set('three')
  mount(h(HeadProvider, null, h(Layout, null)), document.createElement('div'))
  expect(document.title).toBe('Page')
  expect(document.head.querySelector('meta')!.getAttribute('content')).toBe('three')
})

it('an async page opened by a navigation writes its head, and follows it', async () => {
  const opened = signal(false)
  const title = signal('Opened')
  // The mount hooks of an async component itself never run.
  const AsyncPage = (async () => {
    useHead(() => ({ title: title() }))
    await Promise.resolve()
    return null
  }) as unknown as ComponentFn
  const App = () => h('main', null, () => h(opened() ? AsyncPage : Page, null))

  const { html, head } = await renderWithHead(h(App, null))
  document.head.innerHTML = head
  const root = document.createElement('div')
  root.innerHTML = html
  hydrateRoot(root, h(HeadProvider, null, h(App, null)))
  expect(document.title).toBe('Page')

  opened.set(true)
  await vi.waitFor(() => expect(document.title).toBe('Opened'))
  title.set('Changed')
  expect(document.title).toBe('Changed')
})

it('the tags of the server stay while nothing in the browser sets a head, and go with the first page that does', async () => {
  const Next = () => {
    useHead({ meta: [{ name: 'author', content: 'next' }] })
    return null
  }
  const opened = signal(false)
  const { head } = await renderWithHead(h(Page, null))
  document.head.innerHTML = head
  const script = document.head.querySelector('script')!

  mount(h(HeadProvider, null, () => (opened() ? h(Next, null) : null)), document.createElement('div'))
  expect(script.isConnected).toBe(true)
  expect(document.title).toBe('Page')

  opened.set(true)
  expect(script.isConnected).toBe(false)
  expect(document.head.querySelector('meta')!.getAttribute('content')).toBe('next')
})

it('a page that comes later takes over the tags the server wrote for it', async () => {
  const opened = signal(false)
  const { head } = await renderWithHead(h(Page, null))
  document.head.innerHTML = head
  const script = document.head.querySelector('script')!

  mount(h(HeadProvider, null, () => (opened() ? h(Page, null) : null)), document.createElement('div'))
  opened.set(true)
  // The same element: another one would run again.
  expect(document.head.querySelector('script')).toBe(script)
  expect(document.head.querySelectorAll('script')).toHaveLength(1)
})

it('a title template that reads a signal is followed after hydration', async () => {
  const unread = signal(1)
  const Inbox = () => {
    useHead(() => ({ title: 'Inbox', titleTemplate: (title) => `(${unread()}) ${title}`, meta: [{ name: 'author', content: 'me' }] }))
    return null
  }
  const { head } = await renderWithHead(h(Inbox, null))
  document.head.innerHTML = head
  const unmount = mount(h(HeadProvider, null, h(Inbox, null)), document.createElement('div'))
  expect(document.title).toBe('(1) Inbox')

  unread.set(3)
  expect(document.title).toBe('(3) Inbox')

  unmount()
  document.title = 'Next app'
  unread.set(4)
  expect(document.title).toBe('Next app')
})

it('an async page with a fixed head writes it over the tags of the server', async () => {
  const AsyncPage = (async () => {
    useHead({ title: 'Async', meta: [{ name: 'author', content: 'async' }] })
    await Promise.resolve()
    return null
  }) as unknown as ComponentFn
  const { head } = await renderWithHead(h(Page, null))
  document.head.innerHTML = head

  mount(h(HeadProvider, null, h(AsyncPage, null)), document.createElement('div'))
  await vi.waitFor(() => expect(document.title).toBe('Async'))
  expect(document.head.querySelector('meta')!.getAttribute('content')).toBe('async')
  expect(document.head.querySelector('script')).toBeNull()
})

it('a second app without a head of its own leaves the tags of the first', () => {
  document.head.innerHTML = '<title></title>'
  mount(h(HeadProvider, null, h(Page, null)), document.createElement('div'))
  const script = document.head.querySelector('script')!

  mount(h(HeadProvider, null, h('p', null, 'second')), document.createElement('div'))
  expect(script.isConnected).toBe(true)
  expect(document.title).toBe('Page')
})

it('what an inline script changes while it is added is written too', () => {
  const text = signal('before')
  const App = () => {
    useHead(() => ({ meta: [{ name: 'author', content: text() }], script: [{ children: 'run()' }] }))
    return null
  }
  document.head.innerHTML = '<title></title><meta name="old" data-pyreon-head="meta:old">'
  const append = document.head.appendChild.bind(document.head)
  // An inline script runs at once, inside `appendChild`.
  const spy = vi.spyOn(document.head, 'appendChild').mockImplementation((el) => {
    const added = append(el)
    if (el.nodeName === 'SCRIPT') text.set('from the script')
    return added
  })

  mount(h(HeadProvider, null, h(App, null)), document.createElement('div'))
  spy.mockRestore()
  expect(document.head.querySelector('meta')!.getAttribute('content')).toBe('from the script')
})
