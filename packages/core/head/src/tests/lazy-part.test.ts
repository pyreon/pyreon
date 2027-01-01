/**
 * A part of the page whose code still loads (#5555): hydration leaves its HTML standing, so the head keeps what the
 * server wrote for it, until the part has said for itself what it needs, has failed or is gone.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, lazy, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HeadProvider, useHead, type UseHeadInput } from '../index'
import { applyDocumentAttrs, renderWithHead } from '../ssr'

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))
const ends: (() => void)[] = []

const tags = () => [...document.head.querySelectorAll('[data-pyreon-head]')].map((el) => el.id || el.localName)
const htmlAttrs = () => [document.documentElement.className, document.documentElement.lang]

/** What a part sets: a style, and an attribute and a class that its style reads. */
const partHead = (id: string): UseHeadInput => ({
  style: [{ key: id, id, children: `.${id} { color: red }` }],
  link: [{ rel: 'preload', as: 'style', href: `/${id}.css`, id: `${id}-link` }],
  htmlAttrs: { class: id, lang: 'cs' },
})

interface Part {
  view: () => VNodeChild
  /** The code arrives, in the browser. */
  load: () => void
  fail: () => void
}

/** A part that has its code on the server, and waits for it in the browser. */
function createPart(kind: 'lazy' | 'async', id: string, inside: () => VNodeChild = () => null): Part {
  let isServer = true
  const View: ComponentFn = () => {
    useHead(partHead(id))

    return h('section', { class: id }, inside())
  }
  let load = () => {}
  let fail = () => {}
  const code = new Promise<ComponentFn>((resolve, reject) => {
    load = () => resolve(View)
    fail = () => reject(new Error('no code'))
  })
  code.catch(() => {})
  // One for each side: that of the server has its code.
  const sides: ComponentFn[] = [lazy(async () => ({ default: View })), lazy(async () => ({ default: await code }))]
  if (kind === 'async') {
    sides[0] = (async () => h(View, null)) as unknown as ComponentFn
    sides[1] = (async () => h(await code, null)) as unknown as ComponentFn
  }

  return {
    view: () => {
      const Side = sides[isServer ? 0 : 1] as ComponentFn
      isServer = false

      return kind === 'lazy' ? h(Suspense, { fallback: h('i', null) }, h(Side, null)) : h(Side, null)
    },
    load: () => load(),
    fail: () => fail(),
  }
}

const Page: ComponentFn<{ parts: () => VNodeChild; head?: () => UseHeadInput }> = (props) => {
  useHead(props.head ?? (() => ({ title: 'Page', meta: [{ name: 'author', content: 'Ada' }] })))

  return h('main', null, props.parts())
}

/** The page as the server sent it, hydrated. */
async function open(page: () => VNodeChild): Promise<{ root: HTMLElement; sent: Element[]; stop: () => void }> {
  const { html, head, ...attrs } = await renderWithHead(page() as never)
  // The render ran in a browser here, so it wrote its head as well.
  document.head.innerHTML = head
  const doc = new DOMParser().parseFromString(applyDocumentAttrs('<html><body>', attrs.htmlAttrs, attrs.bodyAttrs), 'text/html')
  for (const { name } of [...document.documentElement.attributes]) document.documentElement.removeAttribute(name)
  for (const { name, value } of [...doc.documentElement.attributes]) document.documentElement.setAttribute(name, value)
  const root = document.body.appendChild(document.createElement('div'))
  root.innerHTML = html
  const sent = [...document.head.querySelectorAll('style, link')]
  expect(sent.length).toBeGreaterThan(0)
  const stop = hydrateRoot(root, h(HeadProvider, null, page()))
  ends.push(stop, () => root.remove())
  await settle()

  return { root, sent, stop }
}

afterEach(() => {
  for (const end of ends.splice(0)) end()
  document.head.innerHTML = ''
  for (const { name } of [...document.documentElement.attributes]) document.documentElement.removeAttribute(name)
})

describe.each(['lazy', 'async'] as const)('a part with %s code', (kind) => {
  const page = (...parts: Part[]) => () => h(Page, { parts: () => parts.map((part) => part.view()) })

  it('keeps its tags and attributes while the code loads, as the same elements', async () => {
    const a = createPart(kind, 'a')
    const { root, sent, stop } = await open(page(a))
    expect(root.querySelector('section')).not.toBeNull()
    expect([tags(), htmlAttrs()]).toEqual([['meta', 'a-link', 'a'], ['a', 'cs']])
    a.load()
    await settle()
    expect([tags(), htmlAttrs()]).toEqual([['meta', 'a-link', 'a'], ['a', 'cs']])
    expect(sent.map((el) => el.isConnected)).toEqual([true, true])
    stop()
    expect([tags(), htmlAttrs()]).toEqual([[], ['', '']])
  })

  it('beside another one: each keeps its tags, whichever loads first', async () => {
    const [a, b] = [createPart(kind, 'a'), createPart(kind, 'b')]
    await open(page(a, b))
    const all = ['meta', 'a-link', 'a', 'b-link', 'b']
    expect(tags().sort()).toEqual([...all].sort())
    b.load()
    await settle()
    expect(tags().sort()).toEqual([...all].sort())
    a.load()
    await settle()
    expect(tags().sort()).toEqual([...all].sort())
  })

  it('inside another one', async () => {
    const b = createPart(kind, 'b')
    const a = createPart(kind, 'a', () => b.view())
    const { sent } = await open(page(a))
    a.load()
    await settle()
    expect(sent.map((el) => el.isConnected)).toEqual([true, true, true, true])
    b.load()
    await settle()
    expect(sent.map((el) => el.isConnected)).toEqual([true, true, true, true])
  })

  it('has its own value of an attribute that the page sets, changes and gives up in the meantime', async () => {
    const a = createPart(kind, 'a')
    const shown = signal(true)
    const lang = signal<string | undefined>('en')
    await open(() =>
      h(Page, {
        parts: () => () => (shown() ? a.view() : null),
        head: () => ({ title: 'Page', ...(lang() && { htmlAttrs: { lang: lang() as string } }) }),
      }),
    )
    const seen = [htmlAttrs()]
    lang.set('de')
    seen.push(htmlAttrs())
    lang.set(undefined)
    seen.push(htmlAttrs())
    a.load()
    await settle()
    seen.push(htmlAttrs())
    shown.set(false)
    seen.push(htmlAttrs())
    // The page wrote over the value that the server had for the part, so there is none until its code is there.
    expect(seen).toEqual([['a', 'en'], ['a', 'de'], ['a', ''], ['a', 'cs'], ['', '']])
    expect(document.documentElement.attributes).toHaveLength(0)
  })

  it('keeps its class name on <html> beside one that the page sets, changes and gives up', async () => {
    const a = createPart(kind, 'a')
    const shown = signal(true)
    const theme = signal<string | undefined>('day')
    await open(() =>
      h(Page, {
        parts: () => () => (shown() ? a.view() : null),
        head: () => ({ title: 'Page', ...(theme() && { htmlAttrs: { class: theme() as string } }) }),
      }),
    )
    const now = () => [...document.documentElement.classList].sort()
    const seen = [now()]
    theme.set('night')
    seen.push(now())
    theme.set(undefined)
    seen.push(now())
    a.load()
    await settle()
    seen.push(now())
    shown.set(false)
    seen.push(now())
    expect(seen).toEqual([['a', 'day'], ['a', 'night'], ['a'], ['a'], []])
  })

  it('that goes before its code is there takes its tags with it, and the page keeps its own', async () => {
    const a = createPart(kind, 'a')
    const shown = signal(true)
    await open(() => h(Page, { parts: () => () => (shown() ? a.view() : null) }))
    expect(tags()).toEqual(['meta', 'a-link', 'a'])
    shown.set(false)
    expect([tags(), htmlAttrs()]).toEqual([['meta'], ['', '']])
    a.load()
    await settle()
    expect(tags()).toEqual(['meta'])
  })

  it('whose code never comes keeps its tags until the page goes', async () => {
    const { stop } = await open(page(createPart(kind, 'a')))
    stop()
    expect([tags(), htmlAttrs()]).toEqual([[], ['', '']])
  })

  it('whose code fails gives them up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = createPart(kind, 'a')
    await open(page(a))
    a.fail()
    await settle()
    expect([tags(), htmlAttrs()]).toEqual([['meta'], ['', '']])
    error.mockRestore()
  })

  it('does not hold up the head of the page around it', async () => {
    const a = createPart(kind, 'a')
    const name = signal('one')
    await open(() =>
      h(Page, {
        parts: () => a.view(),
        head: () => ({ title: name(), meta: [{ name: 'author', content: name() }], bodyAttrs: { 'data-name': name() } }),
      }),
    )
    name.set('two')
    expect([document.title, document.head.querySelector('meta')?.getAttribute('content'), document.body.dataset.name]).toEqual(['two', 'two', 'two'])
    expect(tags()).toEqual(['meta', 'a-link', 'a'])
  })
})

it('without such a part the tags nobody asks for go with the hydration', async () => {
  const isServer = { now: true }
  await open(() => {
    const extra = isServer.now ? h(createPartNow('a'), null) : null
    isServer.now = false

    return h(Page, { parts: () => extra })
  })
  expect([tags(), htmlAttrs()]).toEqual([['meta'], ['', '']])
})

const createPartNow = (id: string): ComponentFn => () => {
  useHead(partHead(id))

  return null
}
