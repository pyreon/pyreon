// @vitest-environment happy-dom
/**
 * The head of an island on a page that is static around it (#5546). The app that owns a page takes over the tags the
 * server wrote; an island owns only its part of the page, so it adds and removes its own tags and no other one.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, lazy, Suspense } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '@pyreon/head'
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'
import { signal } from '@pyreon/reactivity'
import { createRouter, RouterProvider } from '@pyreon/router'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateIslands } from '../client'

const PAGE: UseHeadInput = {
  title: 'Shop',
  meta: [{ name: 'description', content: 'All we sell' }],
  link: [{ rel: 'canonical', href: 'https://shop.test/' }],
  htmlAttrs: { lang: 'cs', class: 'compact' },
  bodyAttrs: { 'data-page': 'home' },
}

const Sets: ComponentFn<{ head: () => UseHeadInput }> = (props) => {
  useHead(props.head)

  return null
}

const Fixed: ComponentFn<{ head: UseHeadInput }> = (props) => {
  useHead(props.head)

  return null
}

const ends: (() => void)[] = []

/** The document as the server wrote it, with one empty marker for each island. */
async function open(sets: UseHeadInput[], markers: string[]): Promise<void> {
  const { head, htmlAttrs, bodyAttrs } = await renderWithHead(sets.map((input) => h(Fixed, { head: input })) as never)
  const page = new DOMParser().parseFromString(
    applyDocumentAttrs(
      `<html class="base"><head>${head}</head><body>${markers.map((name, i) => `<pyreon-island data-component="${name}" data-props="{}" data-hydrate="load" data-id-prefix="pyreon-i${i + 1}-"><i></i></pyreon-island>`).join('')}</body></html>`,
      htmlAttrs,
      bodyAttrs,
    ),
    'text/html',
  )
  document.head.innerHTML = page.head.innerHTML
  document.body.innerHTML = page.body.innerHTML
  for (const [el, sent] of [
    [document.documentElement, page.documentElement],
    [document.body, page.body],
  ] as const) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
    for (const a of [...sent.attributes]) el.setAttribute(a.name, a.value)
  }
}

/** Starts the islands of the page; the answer ends them. */
async function start(islands: Record<string, () => VNodeChild>): Promise<() => void> {
  const end = hydrateIslands(
    Object.fromEntries(Object.entries(islands).map(([name, Island]) => [name, () => Promise.resolve(Island as ComponentFn)])),
  )
  ends.push(end)
  for (let i = 0; i < 50 && document.querySelector('pyreon-island:not([data-island-hydrated])'); i++) {
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  expect(document.querySelector('pyreon-island:not([data-island-hydrated])')).toBeNull()

  return end
}

const tag = (selector: string, attr: string) => document.head.querySelector(selector)?.getAttribute(attr) ?? null

const head = () => ({
  title: document.title,
  description: tag('meta[name="description"]', 'content'),
  canonical: tag('link[rel="canonical"]', 'href'),
  keywords: tag('meta[name="keywords"]', 'content'),
  lang: document.documentElement.getAttribute('lang'),
  class: document.documentElement.getAttribute('class'),
  page: document.body.getAttribute('data-page'),
})

const SENT = {
  title: 'Shop',
  description: 'All we sell',
  canonical: 'https://shop.test/',
  keywords: null,
  lang: 'cs',
  class: 'base compact',
  page: 'home',
}

afterEach(() => {
  for (const end of ends.splice(0)) end()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  for (const el of [document.documentElement, document.body]) for (const a of [...el.attributes]) el.removeAttribute(a.name)
})

const NEWS: UseHeadInput = { meta: [{ name: 'keywords', content: 'news' }] }

describe('an island on a static page', () => {
  it.each<[string, () => VNodeChild]>([
    ['a HeadProvider', () => h(HeadProvider, null, h(Fixed, { head: NEWS }))],
    ['a HeadProvider and a function', () => h(HeadProvider, null, h(Sets, { head: () => NEWS }))],
    ['a head context of its own', () => h(HeadProvider, { context: createHeadContext() }, h(Sets, { head: () => NEWS }))],
    [
      'a router of its own',
      () => h(RouterProvider, { router: createRouter({ routes: [], mode: 'hash' }) }, h(Fixed, { head: NEWS })),
    ],
  ])('with %s adds its tags and leaves those of the page', async (_name, Island) => {
    await open([PAGE], ['News'])
    const sent = [...document.head.children]
    const end = await start({ News: Island })
    expect(head()).toEqual({ ...SENT, keywords: 'news' })
    // The same elements, not equal ones.
    expect(sent.every((el) => el.isConnected)).toBe(true)
    end()
    expect(head()).toEqual(SENT)
    expect(sent.every((el) => el.isConnected)).toBe(true)
  })

  it('takes over a tag and an attribute of the page that it sets too, and leaves the others', async () => {
    await open([PAGE], ['News'])
    const text = signal<string | undefined>('News')
    await start({
      News: () =>
        h(
          HeadProvider,
          null,
          h(Sets, {
            head: () => {
              const now = text()

              return now === undefined ? {} : { meta: [{ name: 'description', content: now }], bodyAttrs: { 'data-page': now } }
            },
          }),
        ),
    })
    expect(head()).toEqual({ ...SENT, description: 'News', page: 'News' })
    text.set('More news')
    expect(head()).toEqual({ ...SENT, description: 'More news', page: 'More news' })
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    text.set(undefined)
    expect(head()).toEqual({ ...SENT, description: null, page: null })
  })

  it('takes over what it rendered on the server itself, and changes it', async () => {
    const theme: UseHeadInput = { meta: [{ name: 'keywords', content: 'news' }], htmlAttrs: { class: 'light', 'data-theme': 'light' } }
    await open([PAGE, theme], ['Theme'])
    const sent = document.head.querySelector('meta[name="keywords"]')
    // `htmlAttrs.class` of the later component wins on the server.
    expect(document.documentElement.className).toBe('base light')
    const now = signal<UseHeadInput>(theme)
    await start({ Theme: () => h(HeadProvider, null, h(Sets, { head: now })) })
    expect(document.head.querySelector('meta[name="keywords"]')).toBe(sent)
    now.set({ htmlAttrs: { class: 'dark', 'data-theme': 'dark' } })
    expect(head()).toEqual({ ...SENT, class: 'base dark' })
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    now.set({})
    expect(head()).toEqual({ ...SENT, class: 'base' })
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('keeps its tags beside another island, and each takes its own along', async () => {
    await open([PAGE], ['One', 'Two'])
    const one = signal(true)
    const two = signal(true)
    await start({
      One: () => h(HeadProvider, null, h(Sets, { head: () => (one() ? { ...NEWS, htmlAttrs: { class: 'one', dir: 'ltr' } } : {}) })),
      Two: () =>
        h(HeadProvider, null, h(Sets, { head: () => (two() ? { meta: [{ name: 'author', content: 'Ada' }], htmlAttrs: { class: 'two' } } : {}) })),
    })
    const both = () => [head().keywords, tag('meta[name="author"]', 'content'), document.documentElement.dir, document.documentElement.className]
    expect(both()).toEqual(['news', 'Ada', 'ltr', 'base compact one two'])
    one.set(false)
    expect(both()).toEqual([null, 'Ada', '', 'base compact two'])
    two.set(false)
    expect(both()).toEqual([null, null, '', 'base compact'])
    one.set(true)
    expect(both()).toEqual(['news', null, 'ltr', 'base compact one'])
  })
})

describe('the app that owns the page', () => {
  it('still takes over what the server wrote, and lets go what it does not ask for', async () => {
    await open([PAGE], [])
    const root = document.body.appendChild(document.createElement('div'))
    ends.push(hydrateRoot(root, h(HeadProvider, null, h(Fixed, { head: { title: 'Shop', meta: [{ name: 'description', content: 'New' }] } }))))
    expect(head()).toEqual({ ...SENT, description: 'New', canonical: null, lang: null, class: 'base', page: null })
  })

  it('beside an island: the island keeps its own tags', async () => {
    await open([PAGE], ['News'])
    await start({ News: () => h(HeadProvider, null, h(Fixed, { head: { ...NEWS, htmlAttrs: { class: 'news' } } })) })
    ends.push(mount(h(HeadProvider, null, h(Fixed, { head: { title: 'App' } })), document.createElement('div')))
    expect(head()).toEqual({
      title: 'App',
      description: null,
      canonical: null,
      keywords: 'news',
      lang: null,
      class: 'base news',
      page: null,
    })
  })
})

/** Parts of a page whose code still loads (#5555) beside islands: whose tags wait, and whose stay for good. */
describe('while a part waits for its code', () => {
  const PART: UseHeadInput = { meta: [{ name: 'keywords', content: 'part' }], htmlAttrs: { dir: 'ltr' } }

  /** A part with its code on the server; in the browser it waits. */
  const createPart = () => {
    let load = (_part: ComponentFn) => {}
    let fail = () => {}
    const Part: ComponentFn = () => h('b', null, h(Fixed, { head: PART }))
    const code = new Promise<{ default: ComponentFn }>((resolve, reject) => {
      load = (part) => resolve({ default: part })
      fail = () => reject(new Error('no code'))
    })
    code.catch(() => {})
    const view = (Side: ComponentFn) => h('div', null, h(Suspense, { fallback: h('i', null) }, h(Side, null)))

    return {
      html: () => renderToString(view(lazy(async () => ({ default: Part })))),
      view: () => view(lazy(() => code)),
      load: () => load(Part),
      fail: () => fail(),
    }
  }
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

  it('of an island, the page keeps its tags, also after the code is there', async () => {
    const part = createPart()
    await open([PAGE, PART], ['News'])
    document.querySelector('pyreon-island')!.innerHTML = await part.html()
    const now = signal<UseHeadInput>({})
    await start({ News: () => h(HeadProvider, null, h(Sets, { head: now }), part.view()) })
    expect(head()).toEqual({ ...SENT, keywords: 'part' })
    now.set({ bodyAttrs: { 'data-page': 'news' } })
    expect(head()).toEqual({ ...SENT, keywords: 'part', page: 'news' })
    part.load()
    await settle()
    expect(head()).toEqual({ ...SENT, keywords: 'part', page: 'news' })
  })

  it('of the app, an island that changes its head meanwhile does not keep the app from cleaning up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const part = createPart()
    const own: UseHeadInput = { title: 'Shop' }
    await open([PAGE, PART], ['News'])
    const root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = await part.html()
    ends.push(hydrateRoot(root, h(HeadProvider, null, h(Fixed, { head: own }), part.view())))
    const now = signal<UseHeadInput>({})
    await start({ News: () => h(HeadProvider, null, h(Sets, { head: now })) })
    now.set({ meta: [{ name: 'author', content: 'Ada' }] })
    now.set({})
    // Nothing of the server's head has gone yet: any of it may belong to the part.
    expect(head()).toEqual({ ...SENT, keywords: 'part' })
    part.fail()
    await settle()
    expect(head()).toEqual({ ...SENT, description: null, canonical: null, keywords: null, lang: null, class: 'base', page: null })
    error.mockRestore()
  })
})
