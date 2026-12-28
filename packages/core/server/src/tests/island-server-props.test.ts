/**
 * What a server renders an island WITH.
 *
 * An island that hydrates gets its props from `data-props` in the browser, so
 * the server renders it from the same ones: children, functions, symbols and
 * `undefined` do not cross, a getter is read once, and a `Date` or `Map` keeps
 * its type. The HTML is then what the browser renders, and code the browser
 * is not given does not run in the island's place. A `never` island, and an
 * island inside one, is rendered by the server alone, so it keeps everything.
 * In development, `island()` names what an island does not get.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { _rp, h } from '@pyreon/core'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import type { MockInstance } from 'vitest'
import type { HydrationStrategy } from '../island'
import { island } from '../island'
import { decodeIslandProps } from '../island-decode'

interface CardProps {
  title?: string
  icon?: VNodeChild
  since?: Date
  format?: (text: string) => string
  children?: VNodeChild
}

/** Shows everything it is given. */
const Card = ((props: CardProps) =>
  h('section', null, [
    h('h2', null, props.icon, () => props.title),
    h('time', null, props.since?.getUTCFullYear()),
    h('p', null, props.format === undefined ? 'no format' : props.format('x')),
    h('div', null, props.children ?? 'no children'),
  ])) as ComponentFn

const card = (hydrate: HydrationStrategy) => island(async () => ({ default: Card }), { name: 'Card', hydrate })

/** The `data-props` of the first island in `html` (`null`: it has none), and what the server rendered inside it. */
function islandIn(html: string): { props: Record<string, unknown> | null; inner: string } {
  const [, attrs, inner] = /<pyreon-island([^>]*)>([\s\S]*?)<\/pyreon-island>/.exec(html)!
  const json = /data-props="([^"]*)"/.exec(attrs!)?.[1]?.replaceAll('&quot;', '"')

  return { props: json === undefined ? null : (decodeIslandProps(JSON.parse(json)) as Record<string, unknown>), inner: inner! }
}

const HYDRATING: HydrationStrategy[] = ['load', 'idle', 'visible', 'interaction', 'media(print)']

const streamed = (node: Parameters<typeof renderToStream>[0]) =>
  new Response(renderToStream(node)).text()

describe('the props an island is rendered with on a server', () => {
  let warn: MockInstance<typeof console.warn>
  let error: MockInstance<typeof console.error>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each(HYDRATING)('`%s`: the HTML is what the browser renders from `data-props`', async (hydrate) => {
    const html = await renderToString(
      h(card(hydrate), {
        title: _rp(() => 'from a getter'),
        since: new Date('2026-03-04T00:00:00Z'),
        format: (text: string) => `formatted ${text}`,
      } as never, h('b', null, 'a child')),
    )
    const { props, inner } = islandIn(html)
    expect(inner).toBe(await renderToString(h(Card, props as never)))
    expect(inner).toContain('from a getter')
    expect(inner).toContain('2026')
    expect(inner).toContain('no format')
    expect(inner).toContain('no children')
  })

  it.each(HYDRATING)('`%s`: a child and a function the browser does not get do not run', async (hydrate) => {
    const child = vi.fn(() => h('b', null, 'a child'))
    const format = vi.fn((text: string) => text)
    await renderToString(h(card(hydrate), { format } as never, h(child, null)))
    expect(child).not.toHaveBeenCalled()
    expect(format).not.toHaveBeenCalled()
    expect(warn.mock.calls.map(String).join()).toContain('was passed children')
  })

  it("a `never` island keeps its children and functions: the browser renders nothing there", async () => {
    const format = (text: string) => `formatted ${text}`
    const { props, inner } = islandIn(await renderToString(h(card('never'), { format } as never, h('b', null, 'a child'))))
    expect(props).toBeNull()
    expect(inner).toContain('formatted x')
    expect(inner).toContain('<b>a child</b>')
    expect(warn).not.toHaveBeenCalled()
  })

  it('props that cannot be written: the page still shows the island with them, and dev says why', async () => {
    class User {
      constructor(readonly name: string) {}
    }
    const Greeting = ((props: { user: User }) => h('p', null, `Hello ${props.user.name}`)) as unknown as ComponentFn
    const Isle = island(async () => ({ default: Greeting }), { name: 'Greeting', hydrate: 'load' })
    const { props, inner } = islandIn(await renderToString(h(Isle, { user: new User('Ann') } as never)))
    expect(inner).toContain('Hello Ann')
    expect(props).toEqual({})
    expect(error.mock.calls.map(String).join()).toContain('User')
  })

  it.each([['string', renderToString], ['stream', streamed]] as const)(
    "%s: an island inside a `never` island keeps its children and functions too: the browser never runs it",
    async (_mode, render) => {
      const Load = card('load')
      const format = (text: string) => `formatted ${text}`
      const html = await render(
        h(card('never'), null, h(Load, { format } as never, h('b', null, 'a child')), h(Load, { title: 'deeper' } as never)),
      )
      expect(html).toContain('formatted x')
      expect(html).toContain('<b>a child</b>')
      expect(html).toContain('deeper')
      expect(html).not.toContain('data-props')
      expect(warn).not.toHaveBeenCalled()
    },
  )

  describe('development names what an island does not get', () => {
    const Icon: ComponentFn = () => h('b', null, 'an icon')
    /** The warnings about `Card` when it hydrates and gets `props`. */
    async function warnings(props: Record<string, unknown>): Promise<string[]> {
      await renderToString(h(card('load'), props as never))

      return warn.mock.calls.map(String)
    }

    it.each<[string, props: Record<string, unknown>, named: string[]]>([
      ['a function', { format: (text: string) => text }, ['"format" (a function)']],
      ['a function a getter returns', { format: _rp(() => (text: string) => text) }, ['"format" (a function)']],
      ['functions at any depth', {
        columns: [{ label: 'a', render: () => 'x' }],
        byId: new Map([['a', () => 'x']]),
        all: new Set([() => 'x']),
      }, ['"columns.0.render" (a function)', '"byId.a" (a function)', '"all.0" (a function)']],
      ["an element's event handler", { icon: h('i', { onClick: () => {} }) }, ['"icon.props.onClick" (a function)']],
    ])('%s', async (_name, props, named) => {
      const [text, ...more] = await warnings(props)
      expect(more).toEqual([])
      expect(text).toContain(`[Pyreon] island "Card" does not get these props: ${named.join(', ')}. `)
      expect(text).toContain('Pass data')
      expect(text).toContain("`hydrate: 'never'`")
      expect(error).not.toHaveBeenCalled()
    })

    it.each<[string, props: Record<string, unknown>, places: string[]]>([
      ['a component', { icon: h(Icon, null) }, ['$.icon']],
      ['components in an array and a Map', { icon: [h(Icon, null)], more: new Map([['a', h(Icon, null)]]) },
        ['$.icon[0]', '$.more.<map-value:0>']],
      ['a component in an element', { icon: h('i', null, h(Icon, null)) }, ['$.icon.children[0]']],
    ])('%s: the codec reports it, once', async (_name, props, places) => {
      expect(await warnings(props)).toEqual([])
      expect(error.mock.calls.map((call) => String(call[0]).split(' was left out')[0])).toEqual(
        places.map((place) => `[Pyreon] island "Card": the JSX at "${place}"`),
      )
    })

    it('an island whose component calls a missing function: the warning comes before the error', async () => {
      const Calls = ((props: { label: () => string }) => h('p', null, props.label())) as unknown as ComponentFn
      const Isle = island(async () => ({ default: Calls }), { name: 'Calls', hydrate: 'load' })
      await expect(renderToString(h(Isle, { label: () => 'x' } as never))).rejects.toThrow('label is not a function')
      expect(warn.mock.calls.map(String).join()).toContain('island "Calls" does not get these props: "label" (a function)')
    })

    it('nothing to name: data, and an element that arrives as one', async () => {
      const icon = h('i', { title: 'x' }, 'text')
      expect(await warnings({ title: 'a', since: new Date(0), list: [1, { a: null }], icon, none: undefined })).toEqual([])
    })

    it('production says nothing', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      expect(await warnings({ format: () => 'x', icon: h(Icon, null) })).toEqual([])
    })
  })
})
