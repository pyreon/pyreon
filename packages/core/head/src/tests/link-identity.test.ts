/**
 * #5158 — two `<link>` entries are one tag only when every attribute that
 * gives them a distinct meaning is equal.
 *
 * The derived link key was `rel` + `href`, so links to one URL that mean
 * different things collapsed into one: the `en-US` alternate when `x-default`
 * points at the same URL, an RSS and an Atom feed on one href, an icon in two
 * `sizes` or for two `media` conditions. The key now also holds `hreflang`,
 * `type`, `media` and `sizes` when they are set. `canonical` is one per page
 * whatever its href, so a page's canonical replaces its layout's. An explicit
 * `key` still wins over all of it.
 *
 * The same rule covers `<meta>` without a name: `http-equiv` and `itemprop`
 * metas were keyed by position, so a layout's `charset` and a page's first
 * `http-equiv` were one tag.
 *
 * Every case is checked on the server (string and stream) and on the client,
 * including a client that starts from the server's head and then navigates.
 */
import type { ComponentFn, VNode } from '@pyreon/core'
import { h, pushContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import type { UseHeadInput } from '../context'
import { createHeadContext, HeadContext, HeadProvider, useHead } from '../index'
import { createStreamHead, renderWithHead } from '../ssr'

const ALTERNATES: UseHeadInput = {
  link: [
    { rel: 'alternate', hreflang: 'en-US', href: 'https://example.com/' },
    { rel: 'alternate', hreflang: 'de-DE', href: 'https://example.com/de' },
    { rel: 'alternate', hreflang: 'x-default', href: 'https://example.com/' },
  ],
}

const VARIANTS: UseHeadInput = {
  link: [
    { rel: 'alternate', type: 'application/rss+xml', href: '/feed' },
    { rel: 'alternate', type: 'application/atom+xml', href: '/feed' },
    { rel: 'icon', sizes: '32x32', href: '/i.png' },
    { rel: 'icon', sizes: '16x16', href: '/i.png' },
    { rel: 'icon', media: '(prefers-color-scheme: dark)', href: '/i.svg' },
    { rel: 'icon', media: '(prefers-color-scheme: light)', href: '/i.svg' },
  ],
}

/** A layout and a page, each registering its own head. */
function layoutAndPage(layout: UseHeadInput, page: UseHeadInput): VNode {
  function Page(): VNode {
    useHead(page)
    return h('main', null)
  }
  function Layout(): VNode {
    useHead(layout)
    return h('div', null, h(Page, null))
  }

  return h(Layout, null)
}

function one(input: UseHeadInput): VNode {
  return layoutAndPage({}, input)
}

/** Every `<link>` / `<meta>` of a head string, as `attr=value` lists. */
function linksOf(head: string): string[] {
  return [...head.matchAll(/<link ([^>]*?) data-pyreon-head/g)].map((m) => m[1] as string).sort()
}

function linksInDocument(): string[] {
  return [...document.head.querySelectorAll('link')]
    .map((el) =>
      [...el.attributes]
        .filter((a) => a.name !== 'data-pyreon-head')
        .map((a) => `${a.name}="${a.value}"`)
        .join(' '),
    )
    .sort()
}

async function streamShell(vnode: VNode): Promise<string> {
  const sh = createStreamHead()
  function Injector(): VNode {
    pushContext(new Map([[HeadContext.id, sh.context]]))
    return vnode
  }
  await renderToString(h(Injector as ComponentFn, null))

  return sh.shell()
}

function mountClient(vnode: VNode): () => void {
  const container = document.createElement('div')
  return mount(h(HeadProvider, { context: createHeadContext() }, vnode), container) as unknown as () => void
}

afterEach(() => {
  document.head.innerHTML = ''
})

describe('#5158 — links to one URL with a different meaning are all kept', () => {
  it('string SSR keeps en-US, de-DE and x-default', async () => {
    const { head } = await renderWithHead(one(ALTERNATES))
    expect([...head.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1])).toEqual(['en-US', 'de-DE', 'x-default'])
  })

  it('string SSR keeps both feeds, both icon sizes and both icon media', async () => {
    const { head } = await renderWithHead(one(VARIANTS))
    expect(linksOf(head)).toHaveLength(6)
  })

  it('stream SSR keeps them all', async () => {
    expect((await streamShell(one(ALTERNATES))).match(/ hreflang="/g)).toHaveLength(3)
    expect(linksOf(await streamShell(one(VARIANTS)))).toHaveLength(6)
  })

  it('the client keeps them all', () => {
    const unmount = mountClient(one({ link: [...(ALTERNATES.link ?? []), ...(VARIANTS.link ?? [])] }))
    expect(document.head.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(3)
    expect(document.head.querySelectorAll('link')).toHaveLength(9)
    unmount()
  })
})

describe('#5158 — what still replaces', () => {
  it('a page replaces its layout\'s identical link (same rel, href and variant attributes)', async () => {
    const layout: UseHeadInput = { link: [{ rel: 'alternate', hreflang: 'en-US', href: '/', title: 'layout' }] }
    const page: UseHeadInput = { link: [{ rel: 'alternate', hreflang: 'en-US', href: '/', title: 'page' }] }
    const { head } = await renderWithHead(layoutAndPage(layout, page))
    expect(linksOf(head)).toEqual(['rel="alternate" hreflang="en-US" href="/" title="page"'])
    const unmount = mountClient(layoutAndPage(layout, page))
    expect(linksInDocument()).toEqual(['rel="alternate" hreflang="en-US" href="/" title="page"'])
    unmount()
  })

  it('canonical is one per page: the page\'s replaces the layout\'s, whatever the hrefs', async () => {
    const layout: UseHeadInput = { link: [{ rel: 'canonical', href: 'https://example.com/' }] }
    const page: UseHeadInput = { link: [{ rel: 'canonical', href: 'https://example.com/about' }] }
    const { head } = await renderWithHead(layoutAndPage(layout, page))
    expect(linksOf(head)).toEqual(['rel="canonical" href="https://example.com/about"'])
    expect(linksOf(await streamShell(layoutAndPage(layout, page)))).toEqual([
      'rel="canonical" href="https://example.com/about"',
    ])
    const unmount = mountClient(layoutAndPage(layout, page))
    expect(linksInDocument()).toEqual(['rel="canonical" href="https://example.com/about"'])
    unmount()
  })

  it('an explicit key wins: two different links with one key are one tag', async () => {
    const layout: UseHeadInput = { link: [{ key: 'feed', rel: 'alternate', type: 'application/rss+xml', href: '/rss' }] }
    const page: UseHeadInput = { link: [{ key: 'feed', rel: 'alternate', type: 'application/atom+xml', href: '/atom' }] }
    const { head } = await renderWithHead(layoutAndPage(layout, page))
    expect(linksOf(head)).toEqual(['rel="alternate" type="application/atom+xml" href="/atom"'])
  })
})

describe('#5158 — server and client agree, and client updates leave no stale tag', () => {
  it('a client that starts from the server head writes no duplicate and drops nothing', async () => {
    const { head } = await renderWithHead(one(ALTERNATES))
    document.head.innerHTML = head
    const before = linksInDocument()
    expect(before).toHaveLength(3)
    const unmount = mountClient(one(ALTERNATES))
    expect(linksInDocument()).toEqual(before)
    unmount()
  })

  it('navigating between pages swaps the alternates and the canonical, with nothing stale', () => {
    const lang = signal<'en' | 'de'>('en')
    function En(): VNode {
      useHead({
        link: [
          { rel: 'canonical', href: 'https://example.com/' },
          ...(ALTERNATES.link ?? []),
        ],
      })

      return h('main', null, 'en')
    }
    function De(): VNode {
      useHead({
        link: [
          { rel: 'canonical', href: 'https://example.com/de' },
          { rel: 'alternate', hreflang: 'de-DE', href: 'https://example.com/de' },
          { rel: 'alternate', hreflang: 'x-default', href: 'https://example.com/de' },
        ],
      })

      return h('main', null, 'de')
    }
    const unmount = mountClient(h('div', null, () => (lang() === 'en' ? h(En, null) : h(De, null))))
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('link[hreflang]')).toHaveLength(3)
    lang.set('de')
    expect(linksInDocument()).toEqual([
      'rel="alternate" hreflang="de-DE" href="https://example.com/de"',
      'rel="alternate" hreflang="x-default" href="https://example.com/de"',
      'rel="canonical" href="https://example.com/de"',
    ])
    lang.set('en')
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://example.com/')
    expect([...document.head.querySelectorAll('link[hreflang]')].map((el) => el.getAttribute('hreflang')).sort()).toEqual([
      'de-DE',
      'en-US',
      'x-default',
    ])
    unmount()
  })

  it('a reactive useHead that changes an alternate\'s hreflang replaces it in place', () => {
    const lang = signal('en-US')
    function Page(): VNode {
      useHead(() => ({ link: [{ rel: 'alternate', hreflang: lang(), href: 'https://example.com/' }] }))
      return h('main', null)
    }
    const unmount = mountClient(h(Page, null))
    lang.set('en-GB')
    const links = document.head.querySelectorAll('link')
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute('hreflang')).toBe('en-GB')
    unmount()
  })
})

describe('#5158 class — a meta without a name is keyed by the header or item it declares', () => {
  const layout: UseHeadInput = { meta: [{ charset: 'utf-8' }] }
  const page: UseHeadInput = {
    meta: [{ 'http-equiv': 'refresh', content: '30' }, { itemprop: 'name', content: 'Pyreon' }],
  }

  it('a layout\'s charset and a page\'s http-equiv and itemprop are all kept, on the server and the client', async () => {
    const { head } = await renderWithHead(layoutAndPage(layout, page))
    expect(head).toContain('charset="utf-8"')
    expect(head).toContain('http-equiv="refresh"')
    expect(head).toContain('itemprop="name"')
    expect(await streamShell(layoutAndPage(layout, page))).toContain('charset="utf-8"')
    const unmount = mountClient(layoutAndPage(layout, page))
    expect(document.head.querySelectorAll('meta')).toHaveLength(3)
    unmount()
  })

  it('a page\'s charset or same http-equiv still replaces the layout\'s', async () => {
    const { head } = await renderWithHead(
      layoutAndPage(
        { meta: [{ charset: 'utf-8' }, { 'http-equiv': 'refresh', content: '30' }] },
        { meta: [{ charset: 'iso-8859-1' }, { 'http-equiv': 'refresh', content: '60' }] },
      ),
    )
    expect(head).not.toContain('utf-8')
    expect(head).toContain('charset="iso-8859-1"')
    expect(head).not.toContain('content="30"')
    expect(head).toContain('content="60"')
  })

  it('a meta that declares neither is still keyed by its position', async () => {
    const { head } = await renderWithHead(one({ meta: [{ content: 'bare' }] }))
    expect(head).toContain('<meta content="bare" data-pyreon-head="meta-0" />')
  })
})
