// @vitest-environment node
//
// The server for real: under the `node` environment there is no `window`, so
// `isClient` is `false` with its production value.
import { type ComponentFn, For, h, Show } from '@pyreon/core'
import { computed, effectScope, isClient } from '@pyreon/reactivity'
import { createRouter, RouterProvider } from '@pyreon/router'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it, vi } from 'vitest'
import { defineSearch, useUrlState } from '../index'

const search = defineSearch((raw) => {
  const page = Number(raw.page ?? 1)
  if (!Number.isInteger(page) || page < 1) throw Object.assign(new Error('page'), { issues: [{ path: ['page'] }] })

  return { page, q: raw.q ?? '' }
})

/** Render `Page` as the server does for one request. */
const request = (url: string, Page: ComponentFn): Promise<string> =>
  runWithRequestContext(() => {
    const router = createRouter({ mode: 'history', url, routes: [{ path: '/orders', component: Page }] })

    return renderToString(h(RouterProvider, { router }, h(Page, null)))
  })

it('is a server', () => {
  expect(isClient).toBe(false)
})

describe("a cell renders the request's address", () => {
  it('by its default, and by a schema', async () => {
    const Page = () => {
      const page = useUrlState('page', 1)
      const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
      const cells = useUrlState(search)

      return h('p', null, () => JSON.stringify([page(), tags(), cells.page(), cells.q()]))
    }
    const text = (html: string) => JSON.parse(/<p>(.*?)<\/p>/.exec(html)![1]!.replace(/<!--.*?-->/g, '').replaceAll('&quot;', '"'))
    expect(text(await request('/orders?page=3&tags=a&tags=b&q=x', Page))).toEqual([3, ['a', 'b'], 3, 'x'])
    expect(text(await request('/orders?page=-3&q=x', Page))).toEqual([-3, [], 1, 'x'])
    expect(text(await request('/orders', Page))).toEqual([1, [], 1, ''])
  })

  it('shares nothing between requests that render at the same time', async () => {
    const seen: string[] = []
    const Slow = async (props: { n: string }) => {
      const q = useUrlState('q', '')
      const other = useUrlState('q', '')
      q.set(`${q()}!`)
      await new Promise((resolve) => setTimeout(resolve, 5))
      seen.push(`${props.n}:${q()}:${other()}`)

      return h('i', null, q())
    }
    const html = await Promise.all(
      ['a', 'b', 'c'].map((n) => request(`/orders?q=${n}`, (() => h(Slow as never, { n })) as ComponentFn)),
    )
    expect(seen.sort()).toEqual(['a:a!:a!', 'b:b!:b!', 'c:c!:c!'])
    expect(html.map((text) => /<i>(.*?)<\/i>/.exec(text)![1])).toEqual(['a!', 'b!', 'c!'])
  })
})

describe('without a router', () => {
  it('a cell has its default, can be written, and shares nothing with the next one', async () => {
    const Page = () => {
      const page = useUrlState('page', 7)
      const tags = useUrlState('tags', ['x'], { arrayFormat: 'repeat', debounceMs: 5 })
      page.set(3)
      tags.set(['a', 'b'])
      const written = [page(), tags(), useUrlState('page', 7)()]
      page.remove()

      return h('p', null, JSON.stringify([...written, page()]))
    }
    for (const _ of [1, 2]) expect(await renderToString(h(Page, null))).toBe('<p>[3,["a","b"],7,7]</p>'.replaceAll('"', '&quot;'))
  })
})

describe('a cell made outside of a component', () => {
  /** What a module makes, and what a request does with it. */
  const cells = () => ({ page: useUrlState('page', 1), q: useUrlState(search).q })
  const write = ({ page, q }: ReturnType<typeof cells>) => {
    page.set(5)
    page.update((n) => n + 1)
    page.reset()
    page.remove()
    q.set('mine')
  }

  it('has its default and takes no write: every request would see it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const made = cells()
    const Page = () => {
      const before = `${made.page()}${made.q()}`
      write(made)

      return h('p', null, `${before} ${made.page()}${made.q()}`)
    }
    expect(await request('/orders?page=3&q=x', Page)).toBe('<p>1 1</p>')
    expect(await request('/orders', Page)).toBe('<p>1 1</p>')
    expect(error).toHaveBeenCalledTimes(10)
    expect(String(error.mock.calls[0])).toContain('a write to ?page on the server was ignored')
    expect(String(error.mock.calls[4])).toContain('?q ')
    error.mockRestore()
  })

  // Node runs a module inside the request that loads it first.
  it('while a request runs, does not keep the address of that request', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let made: ReturnType<typeof cells> | undefined
    const Page = async () => {
      await Promise.resolve()
      made ??= cells()

      return h('p', null, `${made.page()}${made.q()}`)
    }
    expect(await request('/orders?page=3&q=x', Page as unknown as ComponentFn)).toContain('<p>1</p>')
    expect(await request('/orders?page=4&q=y', Page as unknown as ComponentFn)).toContain('<p>1</p>')
    expect(warn.mock.calls.map(String)).toEqual([expect.stringContaining('?page is in the address'), expect.stringContaining('?q is in the address')])
    warn.mockRestore()
  })

  it('in a scope of its own, as a store has one, is of the request', async () => {
    const Page = () => {
      const { page, q } = effectScope().runInScope(cells)
      page.set(page() + 1)

      return h('p', null, `${page()}${q()}`)
    }
    expect(await request('/orders?page=3&q=x', Page)).toBe('<p>4x</p>')
  })
})

describe('development says when the default is rendered and the address has a value', () => {
  /** The HTML of `Page` at `?open=1#x`, and the keys that were warned about. */
  const rendered = async (Page: ComponentFn, url = '/orders?a=b&open=1#x?other=1') => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const html = (await request(url, Page)).replace(/<!--.*?-->/g, '')
    const keys = warn.mock.calls.map((call) => /url-state: \?(\w+) is in the address, and the server renders its default/.exec(String(call))![1])
    warn.mockRestore()

    return { html, keys }
  }
  const open = () => useUrlState('open', 0)()
  const Row = () => h('b', null, open())

  it.each<[string, () => unknown]>([
    ['a row of `<For>`', () => h(For, { each: [1], by: (n: unknown) => n as number, children: () => h('b', null, open()) })],
    ['the function child of `<Show>`', () => h(Show, { when: true }, () => h('b', null, open()))],
    ['a function in the markup', () => h('b', null, () => open())],
    ['a function that the component returns', () => () => h('b', null, open())],
    ['an attribute', () => h('i', { title: () => open() }, h('b', null, 0))],
    [
      'a computed',
      () => {
        const value = computed(open)

        return h('b', null, () => value())
      },
    ],
  ])('for a cell made in %s', async (_, view) => {
    expect(await rendered((() => view()) as ComponentFn)).toEqual({ html: expect.stringContaining('<b>0</b>'), keys: ['open'] })
  })

  it.each<[string, () => unknown]>([
    ['the body of a component', () => h('b', null, open())],
    ['a component per row', () => h(For, { each: [1], by: (n: unknown) => n as number, children: () => h(Row, null) })],
    ['a scope, as a store has one', () => h('b', null, effectScope().runInScope(open))],
  ])('not for one made in %s: it shows the address', async (_, view) => {
    expect(await rendered((() => view()) as ComponentFn)).toEqual({ html: expect.stringContaining('<b>1</b>'), keys: [] })
  })

  it('not when the address has no value for it', async () => {
    const Page = (() => h('b', null, () => open())) as ComponentFn
    for (const url of ['/orders', '/orders?opened=1', '/orders#open=1', '/orders#?open=1']) expect((await rendered(Page, url)).keys).toEqual([])
  })
})
