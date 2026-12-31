/**
 * Several heads in one document (#5510): a `<HeadProvider>` with a context of its own, nested or beside the first one, or
 * another app. They count like the components of one head: of a tag that two of them set, the later one's is written, and
 * the earlier one's is back when that is gone. What something else changes on the page stays.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, Fragment, h, Show } from '@pyreon/core'
import { _serverParts } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '../index'
import { applyDocumentAttrs, renderWithHead } from '../ssr'

const Says: ComponentFn<{ head: UseHeadInput | (() => UseHeadInput); children?: VNodeChild }> = (props) => {
  useHead(props.head)

  return props.children
}

const own = (head: UseHeadInput | (() => UseHeadInput)): VNodeChild => h(HeadProvider, { context: createHeadContext() }, h(Says, { head }))

const PAGE: UseHeadInput = {
  title: 'Page',
  titleTemplate: '%s | Shop',
  meta: [{ name: 'description', content: 'All we sell' }],
  link: [{ rel: 'canonical', href: 'https://shop.test/' }],
  htmlAttrs: { lang: 'en', class: 'light' },
}

const ends: (() => void)[] = []

const show = (view: VNodeChild): (() => void) => {
  const end = mount(view, document.body.appendChild(document.createElement('div')))
  ends.push(end)

  return end
}

const head = () => {
  const { documentElement: root } = document

  return [
    document.title,
    document.head.querySelector('meta[name="description"]')?.getAttribute('content'),
    document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    root.getAttribute('lang'),
    root.getAttribute('class'),
  ]
}

/** Renders the view on the server, puts the page into the document, and hydrates it. */
const hydrate = async (view: VNodeChild, sent?: () => void): Promise<void> => {
  const { html, head: tags, htmlAttrs, bodyAttrs } = await renderWithHead(h(Fragment, null, view))
  const page = applyDocumentAttrs(`<html><head>${tags}</head><body><div>${html}</div></body></html>`, htmlAttrs, bodyAttrs)
  const { documentElement, head, body } = new DOMParser().parseFromString(page, 'text/html')
  document.head.innerHTML = head.innerHTML
  document.body.innerHTML = body.innerHTML
  for (const [from, to] of [[documentElement, document.documentElement], [body, document.body]] as const) {
    for (const { name, value } of from.attributes) to.setAttribute(name, value)
  }
  sent?.()
  ends.push(hydrateRoot(document.body.firstElementChild as HTMLElement, view))
}

const fail = (): never => {
  throw new Error('no value')
}

const SENT = ['Page | Shop', 'All we sell', 'https://shop.test/', 'en', 'light']

afterEach(() => {
  for (const end of ends.splice(0)) end()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  for (const el of [document.documentElement, document.body]) for (const { name } of [...el.attributes]) el.removeAttribute(name)
})

describe.each<[string, (second: () => VNodeChild) => VNodeChild]>([
  ['nested', (second) => h(HeadProvider, null, h(Says, { head: PAGE }, second))],
  ['beside the first one', (second) => [h(HeadProvider, null, h(Says, { head: PAGE })), second]],
])('a second head, %s', (_place, page) => {
  const opened = signal(false)
  const dialog = (input: UseHeadInput) => page(() => h(Show, { when: () => opened() }, () => own(input)))

  afterEach(() => opened.set(false))

  it.each<[string, (view: VNodeChild) => Promise<void>]>([
    ['a mounted page', async (view) => void show(view)],
    ['a page of the server', hydrate],
  ])('leaves the tags of %s, and its title goes with it', async (_kind, start) => {
    await start(dialog({ title: 'Dialog' }))
    expect(head()).toEqual(SENT)
    const elements = [...document.head.querySelectorAll('meta, link')]
    opened.set(true)
    expect(head()).toEqual(['Dialog', ...SENT.slice(1)])
    opened.set(false)
    expect(head()).toEqual(SENT)
    expect([...document.head.querySelectorAll('meta, link')]).toEqual(elements)
    expect(elements.every((el) => el.isConnected)).toBe(true)
  })

  it('of a tag and an attribute that both set, its own is written, and the older one is back after it', () => {
    show(dialog({ meta: [{ name: 'description', content: 'A dialog' }], htmlAttrs: { lang: 'cs', dir: 'ltr', class: 'dialog' } }))
    opened.set(true)
    expect(head()).toEqual(['Page | Shop', 'A dialog', 'https://shop.test/', 'cs', 'light dialog'])
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    opened.set(false)
    expect(head()).toEqual(SENT)
    expect(document.documentElement.hasAttribute('dir')).toBe(false)
  })
})

it.each<[string, (head: UseHeadInput) => UseHeadInput | (() => UseHeadInput)]>([
  ['an object', (input) => input],
  ['a function', (input) => () => input],
])('a component that says %s and then throws leaves nothing behind', (_kind, input) => {
  const Broken: ComponentFn = () => {
    useHead(input({ title: 'Broken', meta: [{ name: 'description', content: 'A dialog' }], htmlAttrs: { class: 'dialog' } }))
    throw new Error('the dialog is broken')
  }
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const page = signal('Page')
  const opened = signal(false)

  for (const context of [undefined, createHeadContext()]) {
    page.set('Page')
    opened.set(false)
    const dialog = () => h(ErrorBoundary, { fallback: () => h('p', null, 'closed') }, () => h(HeadProvider, { context }, h(Broken, null)))
    const says = h(Says, { head: () => ({ ...PAGE, title: page() }) }, () => h(Show, { when: () => opened() }, dialog))
    const end = show(h(HeadProvider, null, says))
    opened.set(true)
    expect(document.body.textContent).toBe('closed')
    expect(head()).toEqual(SENT)
    page.set('Next')
    expect(head()).toEqual(['Next | Shop', ...SENT.slice(1)])
    end()
    expect(document.head.querySelector('meta')).toBe(null)
  }
  log.mockRestore()
})

describe('a value of a tag that is no text', () => {
  const written = () => [...document.head.querySelectorAll('meta, script')].map((el) => el.getAttribute('content') ?? el.textContent)

  it('is written as text, also a bigint, and follows when only its text changes', () => {
    const price = signal(1)
    const text = { toString: () => `${price()} EUR` } as unknown as string
    const stock = 12n as unknown as string
    show(own(() => ({ meta: [{ name: 'price', content: text }, { name: 'stock', content: stock }], script: [{ type: 'text/plain', children: stock }] })))
    expect(written()).toEqual(['1 EUR', '12', '12'])
    price.set(2)
    expect(written()).toEqual(['2 EUR', '12', '12'])
  })

  it('and says that there is none leaves the tag empty', () => {
    show(own({ script: [{ type: 'text/plain', children: false as unknown as string }] }))
    expect(written()).toEqual([''])
  })

  it('and that throws from the start does not stop the write of the other heads', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const title = signal('Page')
    show(own(() => ({ meta: [{ name: 'author', content: { toString: fail } as unknown as string }] })))
    show(own(() => ({ title: title(), meta: [{ name: 'description', content: title() }] })))
    title.set('Next')
    expect([document.title, ...written()]).toEqual(['Next', 'Next'])
    expect(log.mock.calls.flat().filter((part) => part instanceof Error)).toEqual([new Error('no value')])
    log.mockRestore()
  })

  it('and means "no attribute" leaves none, on the server too', async () => {
    const link = { rel: 'canonical', href: null, hreflang: false, 'data-on': true } as unknown as { rel: string }
    const { head: tags } = await renderWithHead(h(Says, { head: { link: [link] } }))
    show(own({ link: [link] }))
    expect(tags).toBe('<link rel="canonical" data-on="" data-pyreon-head="link-canonical" />')
    expect(query(document.head, 'link').getAttributeNames().sort()).toEqual(['data-on', 'data-pyreon-head', 'rel'])
  })
})

it('two heads of one server page both take their tags over', async () => {
  const say = (name: string) => h(HeadProvider, null, h(Says, { head: { meta: [{ name, content: name }], bodyAttrs: { [`data-${name}`]: name } } }))
  const tags = () => [...document.head.querySelectorAll('meta')]
  const attrs = () => [...document.body.attributes].map((a) => a.name + '=' + a.value)
  let elements: Element[] = []
  let written: string[] = []
  await hydrate([say('one'), say('two')], () => {
    elements = tags()
    written = attrs()
  })
  expect(elements).toHaveLength(2)
  expect(attrs()).toEqual(written)
  expect(tags().map((el) => elements.indexOf(el))).toEqual([0, 1])
})

describe('which head is the later one', () => {
  it('the one below, also when both come at once', () => {
    show(h(HeadProvider, null, h(Says, { head: { title: 'Page' } }, own({ title: 'Below' }))))
    expect(document.title).toBe('Below')
  })

  it('stays the later one when the earlier one changes', () => {
    const unread = signal(1)
    const opened = signal(true)
    const page = () => ({ title: `(${unread()}) Inbox`, meta: [{ name: 'description', content: `${unread()} unread` }] })
    show([h(HeadProvider, null, h(Says, { head: page })), h(Show, { when: () => opened() }, () => own({ title: 'Letter', meta: [{ name: 'description', content: 'A letter' }] }))])
    unread.set(2)
    expect(head().slice(0, 2)).toEqual(['Letter', 'A letter'])
    opened.set(false)
    expect(head().slice(0, 2)).toEqual(['(2) Inbox', '2 unread'])
  })

  it('a context that is opened again comes after the one that opened meanwhile', async () => {
    const context = createHeadContext()
    const open = (title: string) => show(h(HeadProvider, { context }, h(Says, { head: { title } })))
    const first = open('X')
    show(own({ title: 'Y' }))
    expect(document.title).toBe('Y')
    first()
    await Promise.resolve()
    open('X again')
    expect(document.title).toBe('X again')
  })

  it.each<[string, () => (view: VNodeChild) => VNodeChild]>([
    ['a provider', () => (view) => h(HeadProvider, null, view)],
    ['a context of its own', () => (view) => h(HeadProvider, { context: createHeadContext() }, view)],
  ])('two apps: a click to another page keeps the place of the app, also when only its pages say something (%s)', async (_kind, provider) => {
    const route = signal('Home')
    const said = (title: string): UseHeadInput => ({ title, meta: [{ name: 'description', content: title }], htmlAttrs: { lang: title } })
    const page = () => h(Says, { head: said(route()) }, h('p', null, route()))
    show(provider()([h('button', { onClick: () => route.set('About') }, 'About'), page]))
    const close = show(own(said('Cart')))
    const now = () => [document.body.querySelector('p')?.textContent, document.title, head()[1], document.documentElement.lang]
    expect(now()).toEqual(['Home', 'Cart', 'Cart', 'Cart'])
    document.body.querySelector('button')!.click()
    expect(now()).toEqual(['About', 'Cart', 'Cart', 'Cart'])
    await Promise.resolve()
    route.set('Contact')
    expect(now()).toEqual(['Contact', 'Cart', 'Cart', 'Cart'])
    close()
    expect(now()).toEqual(['Contact', 'Contact', 'Contact', 'Contact'])
  })

  it('the end of an app writes nothing later, and its head is forgotten', async () => {
    const context = createHeadContext()
    const resolve = vi.spyOn(context, 'resolve')
    show(own({ title: 'Page' }))
    show(h(HeadProvider, { context }, h(Says, { head: { title: 'App' } })))()
    document.head.innerHTML = '<title>Theirs</title>'
    resolve.mockClear()
    await Promise.resolve()
    expect(document.head.innerHTML).toBe('<title>Theirs</title>')
    show(own({ title: 'Next' }))
    expect(resolve).not.toHaveBeenCalled()
  })

  it('keeps its place while it says nothing', () => {
    const page = signal<UseHeadInput>({ title: 'Page' })
    show([h(HeadProvider, null, h(Says, { head: page })), own({ title: 'Second' })])
    page.set({})
    expect(document.title).toBe('Second')
    page.set({ title: 'Page again' })
    expect(document.title).toBe('Second')
  })
})

it('three heads: each step back shows the one before, whichever goes first', () => {
  const views = ['one', 'two', 'three'].map((name) => show(own({ title: name, meta: [{ name: 'description', content: name }] })))
  expect(head().slice(0, 2)).toEqual(['three', 'three'])
  views[1]!()
  expect(head().slice(0, 2)).toEqual(['three', 'three'])
  views[2]!()
  expect(head().slice(0, 2)).toEqual(['one', 'one'])
  views[0]!()
  // The last title stays until another page sets one.
  expect(head().slice(0, 2)).toEqual(['one', undefined])
})

it('a tag that something else removed is there again with the next change, and the other head keeps its own', () => {
  const text = signal('a')
  show(own({ meta: [{ name: 'author', content: 'Ada' }] }))
  show(own(() => ({ meta: [{ name: 'description', content: text() }] })))
  document.head.querySelector('meta[name="author"]')!.remove()
  text.set('b')
  expect([...document.head.querySelectorAll('meta')].map((el) => el.getAttribute('content')).sort()).toEqual(['Ada', 'b'])
})

it('the only tag, removed by something else, takes no attribute of the first head with it', () => {
  const text = signal('a')
  document.head.append(document.createElement('base'))
  show(own({ meta: [{ name: 'author', content: 'Ada' }], htmlAttrs: { lang: 'cs', class: 'light' } }))
  show(own(() => ({ bodyAttrs: { 'data-text': text() } })))
  document.head.querySelector('meta')!.remove()
  text.set('b')
  expect(head().slice(3)).toEqual(['cs', 'light'])
  expect(document.body.dataset.text).toBe('b')
})

describe('what something else changes on the page', () => {
  const { documentElement: root } = document
  const page = (lang: string) => ({ ...PAGE, style: [{ children: 'p{}', media: 'all' }], htmlAttrs: { lang, class: 'light' } })
  const style = () => query(document.head, 'style')
  const now = () => [document.title, root.lang, [...root.classList].join(' '), style().media]

  const change = () => {
    document.title = 'Obchod'
    root.lang = 'cs'
    root.classList.replace('light', 'dark')
    root.classList.add('extension')
    style().media = 'print'
  }

  it.each<[string, (view: VNodeChild) => Promise<void>]>([
    ['a mounted page', async (view) => void show(view)],
    [
      'a mounted page whose template has the class name too',
      async (view) => {
        root.className = 'light'
        show(view)
      },
    ],
    ['a page of the server', hydrate],
  ])('stays when another head comes, changes and goes: %s', async (_kind, start) => {
    const lang = signal('en')
    const opened = signal(false)
    const text = signal('a')
    const dialog = () => own(() => ({ meta: [{ name: 'author', content: text() }], htmlAttrs: { class: 'dialog' } }))
    await start([h(HeadProvider, null, h(Says, { head: () => page(lang()) })), h(Show, { when: () => opened() }, dialog)])
    change()
    opened.set(true)
    expect(now()).toEqual(['Obchod', 'cs', 'dark extension dialog', 'print'])
    text.set('b')
    expect(now()).toEqual(['Obchod', 'cs', 'dark extension dialog', 'print'])
    opened.set(false)
    expect(now()).toEqual(['Obchod', 'cs', 'dark extension', 'print'])
    // A new value is written, and only that one.
    lang.set('de')
    expect(now()).toEqual(['Obchod', 'de', 'dark extension', 'print'])
  })

  it('goes when the head asks for something else, and for the first value again', () => {
    const said = signal<UseHeadInput>(page('en'))
    show(h(HeadProvider, null, h(Says, { head: said })))
    change()
    said.set({ ...page('de'), title: 'Next', style: [{ children: 'p{}', media: 'screen' }], htmlAttrs: { lang: 'de' } })
    expect(now()).toEqual(['Next | Shop', 'de', 'dark extension', 'screen'])
    said.set(page('en'))
    expect(now()).toEqual(['Page | Shop', 'en', 'dark extension light', 'all'])
  })
})

it.each<[string, (broken: () => boolean) => UseHeadInput]>([
  ['a title template', (broken) => ({ title: 'First', titleTemplate: (title) => (broken() ? fail() : title) })],
  ['a value', (broken) => ({ title: 'First', bodyAttrs: { id: { toString: () => (broken() ? fail() : 'id') } as unknown as string } })],
  ['a value of a tag', (broken) => ({ title: 'First', meta: [{ name: 'author', content: { toString: () => (broken() ? fail() : 'Ada') } as unknown as string }] })],
  ['the text of a tag', (broken) => ({ title: 'First', style: [{ children: { toString: () => (broken() ? fail() : 'p{}') } as unknown as string }] })],
])('%s that throws costs only its own head, and is reported once', (_kind, input) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const reported = () => log.mock.calls.flat().filter((part) => part instanceof Error)
  const broken = signal(false)
  const text = signal('a')
  show(own(() => ({ ...input(broken), htmlAttrs: { lang: 'en' } })))
  broken.set(true)
  expect(reported()).toEqual([new Error('no value')])
  show(own(() => ({ title: text(), meta: [{ name: 'description', content: text() }] })))
  text.set('b')
  expect([document.title, ...head().slice(1, 4)]).toEqual(['b', 'b', undefined, 'en'])
  broken.set(false)
  text.set('c')
  expect([document.title, document.documentElement.lang, reported().length]).toEqual(['c', 'en', 1])
  log.mockRestore()
})

it('a provider whose child throws while the page starts keeps no tag of the server for itself', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  let broken = false
  const Part: ComponentFn = () => {
    useHead({ meta: [{ name: 'author', content: 'Ada' }] })
    if (broken) throw new Error('the part is broken')

    return null
  }
  const part = () => h(HeadProvider, null, h(Part, null))
  const view = [h(HeadProvider, null, h(Says, { head: PAGE })), h(ErrorBoundary, { fallback: () => 'closed' }, part)]
  await hydrate(view, () => {
    broken = true
    expect(document.head.querySelector('meta[name="author"]')).not.toBe(null)
  })
  expect(_serverParts.waiting).toBe(0)
  expect(document.head.querySelector('meta[name="author"]')).toBe(null)
  expect(head()).toEqual(SENT)
  log.mockRestore()
})

it('what the server wrote for the page stays when the head of an island writes', () => {
  document.head.innerHTML = '<meta name="author" content="Ada" data-pyreon-head="meta-name-author">'
  document.documentElement.setAttribute('lang', 'en')
  document.documentElement.setAttribute('data-pyreon-head-attrs', 'lang')
  const sent = query(document.head, 'meta')
  const context = createHeadContext()
  context.island = 'data-pyreon-head-island'
  show(h(HeadProvider, { context }, h(Says, { head: { title: 'Island', bodyAttrs: { id: 'island' } } })))
  expect([document.title, document.body.id]).toEqual(['Island', 'island'])
  expect(query(document.head, 'meta')).toBe(sent)
  expect(document.documentElement.getAttribute('lang')).toBe('en')
})

it('a title without a text, which code added to a context by hand, is empty', () => {
  document.title = 'Before'
  const context = createHeadContext()
  context.add(Symbol(), { tags: [{ tag: 'title', key: 'title' }] })
  show(h(HeadProvider, { context }, h(Says, { head: { meta: [{ name: 'author', content: 'Ada' }] } })))
  expect(document.title).toBe('')
})

it('a production build writes the same, and what the older head said is back', () => {
  vi.stubEnv('NODE_ENV', 'production')
  try {
    show(own(PAGE))
    const end = show(own({ title: 'Mail', htmlAttrs: { lang: 'cs' } }))
    expect(head()).toEqual(['Mail', ...SENT.slice(1, 3), 'cs', 'light'])
    end()
    expect(head()).toEqual(SENT)
  } finally {
    vi.unstubAllEnvs()
  }
})

it('a render on the server in the same process writes nothing into the document', async () => {
  show(own({ title: 'Page' }))
  await renderWithHead(h(Says, { head: () => ({ title: 'Mail', meta: [{ name: 'description', content: 'Mail' }] }) }))
  expect(head().slice(0, 2)).toEqual(['Page', undefined])
})

it.each<[string, UseHeadInput | (() => UseHeadInput)]>([
  ['an object', { title: 'Page' }],
  ['a function', () => ({ title: 'Page' })],
])('a render to a string beside a document has %s in the page and no warning', async (_kind, input) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { head: tags } = await renderWithHead(h(Says, { head: input }))
  const warned = warn.mock.calls.flat()
  warn.mockRestore()
  expect(tags).toBe('<title>Page</title>')
  expect(warned).toEqual([])
})

it('on the server only the tags of the rendered context are in the page', async () => {
  const { head: tags } = await renderWithHead(h(Says, { head: { title: 'Page' } }, own({ title: 'Own', meta: [{ name: 'author', content: 'Ada' }] })))
  expect(tags).toContain('Page')
  expect(tags).not.toMatch(/Own|Ada/)
})
