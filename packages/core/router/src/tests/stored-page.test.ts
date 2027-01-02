/**
 * A page rendered once and answered for many addresses: which query a cache
 * renders it at, and how the browser takes it over at another one.
 */
import { h, onMount } from '@pyreon/core'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, defineSearch, lazySearch, type Router, type RouteRecord, type RouterOptions, type RouteSearch, RouterProvider, RouterView, useLoaderData, useRoute, useSearch } from '../index'
import { _hydrateStored, _otherQuery, _storedQuery } from '../stored-page'
import { hydrateLoaderData } from '../loader'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
import type { RouterInstance } from '../types'

const Page = () => null
const settle = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms))
const none = (): string => ''

/** page: a positive number, else 1. q: trimmed text. tags: a list. */
const read = (raw: Record<string, string>): Record<string, unknown> => ({
  page: /^0*[1-9]\d*$/.test(raw.page ?? '') ? Number(raw.page) : 1,
  q: (raw.q ?? '').trim(),
  ...(raw.tags ? { tags: raw.tags.split(',') } : {}),
})

const strict = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (raw: unknown) => {
      const { token } = raw as Record<string, string>

      return token ? { value: { token } } : { issues: [{ message: 'required', path: ['token'] }] }
    },
  },
}

const routes: RouteRecord[] = [
  { path: '/list', component: Page, search: defineSearch(read) },
  { path: '/reset', component: Page, search: defineSearch(strict) },
]

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  history.replaceState(null, '', '/')
})

describe('_storedQuery: the shortest query that means the same', () => {
  it.each([
    ['', ''],
    ['?utm_source=x', ''],
    ['?page=1&q=', ''],
    ['?page=abc', ''],
    ['?utm_source=x&page=3', '?page=3'],
    // The way a value is written does not make another page.
    ['?page=003', '?page=3'],
    ['?q=%20tea%20', '?q=tea'],
    ['?page=3&page=9', '?page=3'],
    // The order does not either.
    ['?q=tea&page=2', '?page=2&q=tea'],
    // What the search does not read as plain text keeps its own.
    ['?tags=a,b', '?tags=a%2Cb'],
    ['?q=a%26b%3Dc', '?q=a%26b%3Dc'],
    ['?q=x?page=3', '?q=x%3Fpage%3D3'],
    ['?__proto__=x&constructor=y', ''],
  ])('%j is stored at %j', async (asked, stored) => {
    expect(await _storedQuery(`/list${asked}`, routes, none)).toBe(stored)
  })

  it('stores nothing the search refuses', async () => {
    expect(await _storedQuery('/reset', routes, none)).toBeNull()
    expect(await _storedQuery('/reset?token=t&x=1', routes, none)).toBe('?token=t')
  })

  it('stores nothing for more than 32 parameters', async () => {
    const many = (n: number): string => `/list?${Array.from({ length: n }, (_, i) => `x${i}=1`).join('&')}`

    expect(await _storedQuery(many(32), routes, none)).toBe('')
    expect(await _storedQuery(many(33), routes, none)).toBeNull()
  })

  it('stores nothing it cannot tell apart', async () => {
    const odd: RouteRecord[] = [{ path: '/list', component: Page, search: defineSearch((raw) => ({ since: new Date(raw.since ?? 0), keep: new Map() })) }]

    expect(await _storedQuery('/list?since=2026', odd, none)).toBeNull()
  })

  it('keeps the text of a value that does not read back the same', async () => {
    const cents = (raw: Record<string, string>) => ({ price: Number(raw.price ?? 0) * 100 })
    expect(await _storedQuery('/sale?price=3', [{ path: '/sale', component: Page, search: defineSearch(cents) }], none)).toBe('?price=3')
  })

  it('keeps what the own key of the app tells apart', async () => {
    const tells = (query: string): string => new URLSearchParams(query).get('lang') ?? ''

    expect(await _storedQuery('/list?utm=1&lang=cs&page=2', routes, tells)).toBe('?lang=cs&page=2')
    expect(await _storedQuery('/list?utm=1&lang=cs&page=2', null, tells)).toBe('?lang=cs')
  })

  it('loads a lazy search first, and stores nothing when it does not load', async () => {
    const load = vi.fn(() => Promise.resolve(read))
    const lazily = (search: RouteSearch): RouteRecord[] => [{ path: '/list', component: Page, search }]

    expect(await _storedQuery('/list?page=02', lazily(lazySearch(load)), none)).toBe('?page=2')
    expect(load).toHaveBeenCalledTimes(1)
    expect(await _storedQuery('/list?page=2', lazily(lazySearch(() => Promise.reject(new Error('gone')))), none)).toBeNull()
  })
})

describe('_hydrateStored: the browser at another address than the page was rendered for', () => {
  let router: Router | null = null
  let cleanup: (() => void) | null = null
  let options: Partial<RouterOptions> = {}

  afterEach(() => {
    cleanup?.()
    router?.destroy()
    router = null
    cleanup = null
    options = {}
    isRefreshing = false
    loader.mockReset().mockImplementation(rowsOf)
  })

  const rowsOf = ({ search }: { search: { page: number } }) => `rows of ${search.page}`
  const loader = vi.fn(rowsOf)
  const seen: string[] = []
  let isRefreshing = false
  let refreshed: Promise<string> | undefined
  function List() {
    const search = useSearch<typeof read>()
    const route = useRoute()
    const rows = useLoaderData<string>()
    seen.push(`${JSON.stringify(route().query)} ${rows()}`)
    if (isRefreshing) onMount(() => void (refreshed = router!.revalidate().then(() => 'done', (error: Error) => error.message)))

    return h('p', null, () => `${search().page} ${route().query.ref ?? '-'} ${rows()}`)
  }
  const pages: RouteRecord[] = [
    { path: '/list', component: List, search: defineSearch(read), loader: loader as never },
    { path: '/plain', component: List },
    { path: '/shown', component: List, search: defineSearch(read) },
    { path: '/old', component: List, loader: loader as never },
    { path: '/kept', component: List, loader: loader as never, loaderKey: () => 'rows' },
    { path: '/reset', component: () => h('p', null, 'reset'), search: defineSearch(strict) },
  ]

  /** The page as it was stored at `stated`, opened at `address`. */
  function open(address: string, stated: string | null, html: string, data: unknown) {
    history.replaceState(null, '', address)
    document.head.innerHTML = stated === null ? '' : `<meta name="pyreon-query" content="${stated}">`
    document.body.innerHTML = `<div id="app"><div data-pyreon-router-view><p>${html}</p></div></div>`
    const container = document.getElementById('app')!
    const node = container.querySelector('p')!
    seen.length = 0
    loader.mockClear()
    router = createRouter({ ...options, routes: pages, mode: 'history' })
    const app = h(RouterProvider, { router }, h(RouterView, null))
    const other = _otherQuery()
    const hydrate = () => hydrateRoot(container, app)
    // The client puts the data in place itself for a page of this address.
    if (other === null) hydrateLoaderData(router as RouterInstance, data)
    cleanup = other === null ? hydrate() : _hydrateStored(router as RouterInstance, other, data, hydrate)
    if (cleanup === null) {
      container.replaceChildren()
      cleanup = mount(app, container)
    }

    return { container, node }
  }
  const data = { '/list': 'rows of 1' }

  it('hydrates what the markup shows, then loads the page of the address', async () => {
    const { container, node } = open('/list?page=3', '', '1 - rows of 1', data)

    expect(seen).toEqual(['{} rows of 1'])
    expect(container.textContent).toBe('1 - rows of 1')
    await settle(10)

    expect(loader).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe('3 - rows of 3')
    expect(container.querySelector('p')).toBe(node)
    expect(location.search).toBe('?page=3')
  })

  describe('`afterEach` is told of the page once', () => {
    const heard = (): string[] => {
      const said: string[] = []
      options = { afterEach: [(to, from) => void said.push(`${to.path} ${JSON.stringify(to.query)} from ${from.matched.length > 0 ? JSON.stringify(from.query) : 'nowhere'}`)] }

      return said
    }

    it.each([
      ['/list?page=3', '/list {"page":"3"} from nowhere'],
      ['/list?ref=mail', '/list {"ref":"mail"} from nowhere'],
      ['/shown?page=3', '/shown {"page":"3"} from nowhere'],
    ])('with the query of the address: %s', async (address, said) => {
      const all = heard()
      open(address, '', '1 - rows of 1', data)
      await settle(10)
      expect(all).toEqual([said])
      await router!.push('/plain')
      expect(all).toHaveLength(2)
    })

    it('with the query that it was stored at, when that page stays', async () => {
      const all = heard()
      const { container } = open('/list?page=3', '', '1 - rows of 1', data)
      router!.beforeEach((to) => to.query.page !== '3')
      await settle(10)
      expect(container.textContent).toBe('1 - rows of 1')
      expect(all).toEqual(['/list {} from nowhere'])
    })

    it.each([
      ['a page that is there at once counts as the first one', '/plain', ['/plain {} from nowhere']],
      ['a page that loads leaves the stored one', '/old', ['/list {} from nowhere', '/old {} from {}']],
    ])('when another page is opened meanwhile: %s', async (_, next, said) => {
      const all = heard()
      open('/list?page=3', '', '1 - rows of 1', data)
      await router!.push(next)
      await settle(10)
      expect(all).toEqual(said)
    })
  })

  it.each(['/list?page=3#row', '/list?ref=mail#row', '/plain?ref=mail#row'])('keeps the fragment: %s', async (address) => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    open(address, '', '1 - rows of 1', data)
    await settle(10)

    expect(location.pathname + location.search + location.hash).toBe(address)
    // The browser went to it when the page opened.
    expect(scrollTo).not.toHaveBeenCalled()
    scrollTo.mockRestore()
  })

  it('takes a parameter the search does not read in place: nothing loads', async () => {
    const { container } = open('/list?ref=mail', '', '1 - rows of 1', data)
    await settle(10)

    expect(loader).not.toHaveBeenCalled()
    expect(container.textContent).toBe('1 mail rows of 1')
    expect(router!.currentRoute().query).toEqual({ ref: 'mail' })
  })

  it('keeps the loader data of a page without a `search`, whose key is the query', async () => {
    const { container } = open('/old?ref=mail', '', '- - rows of 1', { '/old': 'rows of 1' })
    await settle(10)

    expect(loader).not.toHaveBeenCalled()
    expect(container.textContent).toContain('mail rows of 1')
  })

  it.each([
    ['new data: the page shows it', () => 'rows of 9', 'mail rows of 9'],
    ['`redirect()`: the router goes there', () => redirect('/plain?ref=went'), 'went'],
  ])('a refresh that the page starts while it mounts is for the address: its loader says %s', async (_, answer, text) => {
    loader.mockImplementation(answer)
    isRefreshing = true
    const { container } = open('/old?ref=mail', '', '- - rows of 1', { '/old': 'rows of 1' })
    await settle(20)
    expect(container.textContent).toContain(text)
  })

  it.each([
    ['where to go', () => redirect('/plain?ref=went'), ['done', '/plain', false, []]],
    ['that there is nothing', () => notFound(), ['done', '/kept', true, []]],
    ['a failure', () => Promise.reject(new Error('down')), ['down', '/kept', false, ['down']]],
  ])('and so is one of data whose key does not hold the query: its loader says %s', async (_, answer, expected) => {
    loader.mockImplementation((async () => (await settle(5), answer())) as never)
    isRefreshing = true
    const onError = vi.fn()
    options = { onError }
    const { container } = open('/kept?ref=mail', '', '- - rows of 1', { '/kept': 'rows of 1' })
    await settle(30)
    const { path, isNotFound = false } = router!.currentRoute()
    expect([await refreshed, path, isNotFound, onError.mock.calls.map(([error]) => error.message)]).toEqual(expected)
    if (expected[0] === 'down') expect(container.textContent).toContain('mail rows of 1')
  })

  it('takes the address in place on a page without a loader', async () => {
    const { container } = open('/plain?ref=mail', '', '- - ', {})
    await settle(10)

    expect(container.textContent).toContain('mail')
  })

  it('shows another search of a page without a loader at once: nothing paints in between', () => {
    const { container, node } = open('/shown?page=3', '', '1 - undefined', {})
    expect(container.textContent).toBe('3 - undefined')
    expect(container.querySelector('p')).toBe(node)
  })

  it('renders afresh when the address names another page', () => {
    history.replaceState(null, '', '/reset')
    document.head.innerHTML = '<meta name="pyreon-query" content="?token=t">'
    router = createRouter({ routes: pages, mode: 'history' })
    const hydrate = vi.fn()

    expect(_hydrateStored(router as RouterInstance, _otherQuery()!, undefined, hydrate)).toBeNull()
    expect(hydrate).not.toHaveBeenCalled()
  })

  it.each([
    ['states no query', null],
    ['states the query of the address', '?page=3'],
  ])('hydrates a page that %s at once', async (_, stated) => {
    const { container, node } = open('/list?page=3', stated, '3 - rows of 3', { '/list': 'rows of 3' })
    expect(_otherQuery()).toBeNull()
    expect(router!.currentRoute().query).toEqual({ page: '3' })
    await settle(10)

    expect(loader).not.toHaveBeenCalled()
    expect(container.textContent).toContain('3 -')
    expect(container.querySelector('p')).toBe(node)
  })

  it('leaves a navigation the page started itself alone', async () => {
    history.replaceState(null, '', '/list?page=3')
    document.head.innerHTML = '<meta name="pyreon-query" content="">'
    router = createRouter({ routes: pages, mode: 'history' })
    const own = router
    _hydrateStored(router as RouterInstance, _otherQuery()!, data, () => own.push('/plain'))
    await settle(10)

    expect(router.currentRoute().path).toBe('/plain')
  })
})
