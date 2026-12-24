// @vitest-environment node
/**
 * Which query data a server-rendered page sends to the browser
 * (`request-transfer.ts`), through the real `createHandler` in string and
 * stream mode. The rule is fail closed: every reason NOT to send has a case
 * here that fails when its condition is removed. The exceptions: a second copy
 * of `@pyreon/reactivity`, which needs a built server
 * (`transfer-built.test.ts`), and islands (`query-transfer-islands.ssr.test.ts`).
 *
 * The data of a refused case is `S3CRET`, and the assertion is on the whole
 * document, not only on the transfer script.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { Async, ErrorBoundary, h, Suspense } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { _transferProducers } from '@pyreon/reactivity/internal'
import { notFound, redirect, type RouteRecord, RouterView } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { createHandler, type Middleware } from '@pyreon/server'
import { type DehydratedState, hydrate, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
} from '../index'
import { createSyncStoragePersister, PersistQueryClientProvider } from '../persist'
import { jsonFault } from '../request-transfer'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const MODES = ['string', 'stream'] as const
type Mode = (typeof MODES)[number]
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

let warn: MockInstance<typeof console.warn>
let error: MockInstance<typeof console.error>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())
const warnings = () => warn.mock.calls.map((c) => String(c[0]))

type Wire = Record<string, { d: unknown; t: number; k?: unknown; i?: 1 }>

/** Every transfer entry of `html`, its scripts evaluated in order as the browser does. */
function entriesOf(html: string): Array<{ k: string; v: Wire }> {
  const self: { __PYREON_TRANSFER__?: Array<{ k: string; v: Wire }> } = {}
  for (const [, body] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!body!.includes('__PYREON_TRANSFER__')) continue
    // oxlint-disable-next-line no-new-func -- evaluating the page's own script
    new Function('self', 'document', body!)(self, { currentScript: null })
  }

  return self.__PYREON_TRANSFER__ ?? []
}

/** The queries sent under `channel`, by hash. */
const sentIn = (html: string, channel = 'query'): Wire => entriesOf(html).find((e) => e.k === channel)?.v ?? {}

/** Their data, by hash. */
const dataIn = (html: string, channel?: string) =>
  Object.fromEntries(Object.entries(sentIn(html, channel)).map(([hash, q]) => [hash, q.d]))

interface PageOptions {
  client: CoreQueryClient
  /** The provider of the client (default: `QueryClientProvider`). */
  provider?: typeof QueryClientProvider
  component: ComponentFn
  mode?: Mode
  route?: Omit<RouteRecord, 'path' | 'component'>
  middleware?: Middleware[]
  url?: string
  suspenseTimeoutMs?: number
}

/** One request for a page whose layout provides `client`. */
async function get(o: PageOptions): Promise<{ html: string; res: Response }> {
  const handler = createHandler({
    App: () => h(o.provider ?? QueryClientProvider, { client: o.client as QueryClient }, h(RouterView, null)),
    routes: [{ path: '/', component: o.component, ...o.route } as RouteRecord],
    mode: o.mode ?? 'string',
    template: TEMPLATE,
    clientEntry: false,
    ...(o.middleware ? { middleware: o.middleware } : {}),
    ...(o.suspenseTimeoutMs ? { suspenseTimeoutMs: o.suspenseTimeoutMs } : {}),
  })
  const res = await handler(new Request(o.url ?? 'http://x/'))

  return { html: await res.text(), res }
}

const SECRET = 'S3CRET'
const HASH = '["me"]'

const newClient = (config?: ConstructorParameters<typeof QueryClient>[0]) =>
  new QueryClient({ ...config, defaultOptions: { queries: { staleTime: 60_000 }, ...config?.defaultOptions } })

/** A loader that fetches `['me']` and returns nothing. */
const prefetch =
  (client: CoreQueryClient, options: object = {}, data: unknown = { name: SECRET }) =>
  async (): Promise<void> => {
    await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => data, ...options })
  }

const useMe = (options: object = {}) =>
  useQuery(() => ({ queryKey: ['me'], queryFn: async () => ({ name: SECRET }), ...options }))

/** A component that reads the data and shows only that it is there, so the secret can only come from the transfer. */
const Reads: ComponentFn = () => {
  const me = useMe()

  return h('p', null, () => (me.data() === undefined ? 'pending' : 'has data'))
}

async function expectNothingSent(o: PageOptions): Promise<Response> {
  const { html, res } = await get(o)
  expect(html).not.toContain(SECRET)
  expect(entriesOf(html)).toEqual([])

  return res
}

// ─── Sent ───────────────────────────────────────────────────────────────────

describe('a query a component rendered is sent with the page', () => {
  it.each(MODES)('%s: its data and when it was fetched, once, and nothing else about it', async (mode) => {
    const client = newClient()
    const queryFn = vi.fn(async () => ({ name: 'ann' }))
    const before = Date.now()
    const { html } = await get({
      client,
      mode,
      route: { loader: async () => void (await client.prefetchQuery({ queryKey: ['me'], queryFn, meta: { internal: SECRET } })) },
      component: () => {
        const me = useQuery(() => ({ queryKey: ['me'], queryFn }))

        return h('p', null, () => me.data()?.name)
      },
    })
    expect(html).toContain('ann')
    expect(queryFn).toHaveBeenCalledTimes(1)
    expect(entriesOf(html)).toEqual([{ k: 'query', v: { [HASH]: { d: { name: 'ann' }, t: expect.any(Number) } } }])
    expect(sentIn(html)[HASH]!.t).toBeGreaterThanOrEqual(before)
    expect(sentIn(html)[HASH]!.t).toBeLessThanOrEqual(Date.now())
    expect(html.split('"ann"').length - 1).toBe(1)
    expect(html).not.toContain(SECRET)
  })

  it('stream: a query of a late Suspense boundary', async () => {
    const client = newClient()
    async function Late(): Promise<VNodeChild> {
      await tick(5)
      await prefetch(client, {}, { name: 'late' })()

      return h(Reads, null)
    }
    const { html } = await get({
      client,
      mode: 'stream',
      component: () => h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null)),
    })
    expect(html).toContain('has data')
    expect(dataIn(html)).toEqual({ [HASH]: { name: 'late' } })
  })

  it('every hook: infinite, one and many in `<Async>`, many', async () => {
    const client = newClient()
    const one = (key: string) => ({ queryKey: [key], queryFn: async () => key })
    const pages = {
      queryKey: ['pages'],
      queryFn: async ({ pageParam }: { pageParam: number }) => `page ${pageParam}`,
      initialPageParam: 0,
      getNextPageParam: () => 1,
    }
    const { html } = await get({
      client,
      route: {
        loader: async () => {
          await Promise.all([...['a', 'b', 'c', 'd', 'e'].map((k) => client.prefetchQuery(one(k))), client.prefetchInfiniteQuery(pages)])
        },
      },
      component: () => {
        const infinite = useInfiniteQuery(() => pages)
        const single = useQuery(() => one('a'))
        const many = useQueries(() => [one('b'), one('c')])
        const together = useQueries(() => [one('d'), one('e')])

        return h('div', null, [
          () => infinite.data()?.pages.join(),
          h(Async<typeof single>, { of: single, children: (data) => data() }),
          () => many().map((r) => r.data).join(),
          h(Async<typeof together>, { of: together, children: (data) => data().join() }),
        ])
      },
    })
    expect(html).toContain('page 0')
    expect(dataIn(html)).toEqual({
      '["pages"]': { pages: ['page 0'], pageParams: [0] },
      '["a"]': 'a',
      '["b"]': 'b',
      '["c"]': 'c',
      '["d"]': 'd',
      '["e"]': 'e',
    })
    expect(sentIn(html)['["pages"]']!.i).toBe(1)
    expect(sentIn(html)['["a"]']!.i).toBeUndefined()
  })

  it.each<[string, (me: ReturnType<typeof useMe>) => unknown]>([
    ['data.peek()', (me) => me.data.peek()],
    ['result().data', (me) => me.result().data],
  ])('a read by `%s` counts as well', async (_name, read) => {
    const client = newClient()
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, 'x') },
      component: () => {
        const me = useMe()

        return h('p', null, String(read(me)))
      },
    })
    expect(html).toContain('<p>x</p>')
    expect(dataIn(html)).toEqual({ [HASH]: 'x' })
  })

  it('`<Async>` reads the data itself, also for a content that does not', async () => {
    const client = newClient()
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, 'x') },
      component: () => h('p', null, h(Async, { of: useMe(), children: () => 'shown' })),
    })
    expect(html).toContain('shown')
    expect(dataIn(html)).toEqual({ [HASH]: 'x' })
  })

  it('`pending()` of several queries alone sends nothing', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      route: { loader: prefetch(client) },
      component: () => {
        const all = useQueries(() => [{ queryKey: ['me'], queryFn: async () => ({ name: SECRET }) }])

        return h('p', null, () => String(all.pending()))
      },
    })
  })

  it('a fetch that starts while the page renders does not keep the data out', async () => {
    const client = newClient()
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, 'x') },
      component: () => {
        const me = useMe({ queryFn: () => new Promise(() => {}) })
        const { isFetching } = me
        void me.refetch()

        return h('p', null, () => `${String(isFetching())} ${String(me.data())}`)
      },
    })
    expect(html).toContain('true x')
    expect(dataIn(html)).toEqual({ [HASH]: 'x' })
  })

  it('a query with a hash of its own sends its key too', async () => {
    const client = newClient()
    const options = { queryKey: ['me', 1], queryHash: 'mine' }
    const { html } = await get({
      client,
      route: { loader: prefetch(client, options, 'x') },
      component: () => {
        const me = useMe(options)

        return h('p', null, () => String(me.data()))
      },
    })
    expect(sentIn(html)).toEqual({ mine: { d: 'x', t: expect.any(Number), k: ['me', 1] } })
  })

  it('`transfer: true`: a query only a loader fetched', async () => {
    const client = newClient()
    const next = queryOptions({ queryKey: ['next'], queryFn: async () => 'soon', transfer: true })
    const { html } = await get({
      client,
      route: { loader: async () => void (await client.prefetchQuery(next)) },
      component: () => h('p', null, 'page'),
    })
    expect(dataIn(html)).toEqual({ '["next"]': 'soon' })
  })

  it('the loader the docs recommend: the query is fetched once, and the page that shows it sends it', async () => {
    const client = newClient()
    const queryFn = vi.fn(async () => ({ name: 'ann' }))
    const me = queryOptions({ queryKey: ['me'], queryFn })
    const load = async (): Promise<void> => {
      await client.query({ ...me, staleTime: 'static' })
    }
    const { html } = await get({
      client,
      route: {
        loader: async () => {
          await load()
          await load()
        },
      },
      component: () => {
        const q = useQuery(() => me)

        return h('p', null, () => q.data()?.name)
      },
    })
    expect(html).toContain('<p>ann</p>')
    expect(dataIn(html)).toEqual({ [HASH]: { name: 'ann' } })
    expect(queryFn).toHaveBeenCalledTimes(1)
  })

  it('`transfer` in `setQueryDefaults` is the default of the queries under that key', async () => {
    const client = newClient()
    client.setQueryDefaults(['me'], { transfer: false })
    client.setQueryDefaults(['next'], { transfer: true })
    const { html } = await get({
      client,
      component: Reads,
      route: {
        loader: async () => {
          await prefetch(client)()
          await client.ensureQueryData({ queryKey: ['next', 1], queryFn: async () => 'soon' })
        },
      },
    })
    expect(dataIn(html)).toEqual({ '["next",1]': 'soon' })
    expect(html).not.toContain(SECRET)
  })

  it('`transfer` in `defaultOptions.queries` is every query\'s default', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, transfer: true } } })
    const { html } = await get({
      client,
      route: {
        loader: async () => {
          await client.ensureQueryData({ queryKey: ['a'], queryFn: async () => 1 })
          await client.prefetchQuery({ queryKey: ['b'], queryFn: async () => SECRET, transfer: false })
        },
      },
      component: () => h('p', null, 'page'),
    })
    expect(dataIn(html)).toEqual({ '["a"]': 1 })
    expect(html).not.toContain(SECRET)
  })

  it('`serializeData` of the client makes data JSON can carry', async () => {
    const client = newClient({ defaultOptions: { dehydrate: { serializeData: (d: { at: Date }) => ({ at: d.at.toISOString() }) } } })
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, { at: new Date(0) }) },
      component: Reads,
    })
    expect(dataIn(html)).toEqual({ [HASH]: { at: '1970-01-01T00:00:00.000Z' } })
  })

  it('the script carries the CSP nonce, and data cannot end it', async () => {
    const client = newClient()
    const evil = '</script><script>alert(1)</script><!--<script>\u2028'
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, { evil }) },
      component: Reads,
      middleware: [(ctx) => void (ctx.locals.cspNonce = 'r4nd')],
    })
    expect(html).toContain('<script nonce="r4nd">(self.__PYREON_TRANSFER__=')
    expect(html).not.toContain('<script>alert(1)')
    expect(html).not.toContain('\u2028')
    expect(dataIn(html)).toEqual({ [HASH]: { evil } })
  })
})

// ─── Never sent ─────────────────────────────────────────────────────────────

describe('never sent: the visitor did not get this page', () => {
  it.each(MODES)('%s: a guard refused the route', async (mode) => {
    const client = newClient()
    await expectNothingSent({
      client,
      mode,
      component: Reads,
      route: {
        beforeEnter: async () => {
          await prefetch(client, { transfer: true })()

          return false
        },
      },
    })
  })

  it.each(MODES)('%s: a guard or loader redirected', async (mode) => {
    for (const where of ['beforeEnter', 'loader'] as const) {
      const client = newClient()
      const res = await expectNothingSent({
        client,
        mode,
        component: Reads,
        route: {
          [where]: async () => {
            await prefetch(client, { transfer: true })()

            return where === 'loader' ? redirect('/login') : '/login'
          },
        },
      })
      expect(res.status).not.toBe(200)
    }
  })

  it.each(MODES)('%s: a full 404 page (the loader said notFound() after it fetched)', async (mode) => {
    const client = newClient()
    const res = await expectNothingSent({
      client,
      mode,
      component: Reads,
      route: {
        notFoundComponent: () => h('p', null, 'missing'),
        loader: async () => {
          await prefetch(client, { transfer: true })()

          return notFound()
        },
      },
    })
    expect(res.status).toBe(404)
  })

  it.each(MODES)('%s: a bare 404 or 403 a middleware answered', async (mode) => {
    for (const status of [404, 403]) {
      const client = newClient()
      const res = await expectNothingSent({
        client,
        mode,
        component: Reads,
        middleware: [
          async () => {
            await prefetch(client, { transfer: true })()

            return new Response('no', { status })
          },
        ],
      })
      expect(res.status).toBe(status)
    }
  })

  it.each(MODES)('%s: a page whose part failed and shows a fallback', async (mode) => {
    const client = newClient()
    const Denied: ComponentFn = () => {
      useMe().data()
      throw new Error('not allowed')
    }
    const res = await expectNothingSent({
      client,
      mode,
      component: () => h(ErrorBoundary, { fallback: () => h('p', null, 'failed') }, h(Denied, null)),
      route: { loader: prefetch(client, { transfer: true }) },
    })
    expect(res.status).toBe(200)
  })

  it('stream: a late part failed after the rest of the page, with its query, went out', async () => {
    const client = newClient()
    async function Fails(): Promise<VNodeChild> {
      await tick(5)
      throw new Error('late failure')
    }
    await expectNothingSent({
      client,
      mode: 'stream',
      route: { loader: prefetch(client) },
      component: () => h('div', null, [h(Reads, null), h(Suspense, { fallback: 'wait' }, h(Fails as unknown as ComponentFn, null))]),
    })
  })

  it('stream: a page with a boundary that timed out', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      mode: 'stream',
      suspenseTimeoutMs: 10,
      route: { loader: prefetch(client) },
      component: () => h('div', null, [h(Reads, null), h(Suspense, { fallback: 'wait' }, h((async () => void (await tick(200))) as unknown as ComponentFn, null))]),
    })
  })
})

describe('never sent: the client is not this request\'s own', () => {
  it.each(MODES)('%s: a client shared between requests, even with `transfer: true`', async (mode) => {
    const client = newClient({ shareAcrossRequests: true })
    const { html } = await get({ client, mode, component: Reads, route: { loader: prefetch(client, { transfer: true }) } })
    expect(html).toContain('has data')
    expect(html).not.toContain(SECRET)
    expect(entriesOf(html)).toEqual([])
  })

  it('a client from TanStack itself', async () => {
    const client = new CoreQueryClient({ defaultOptions: { queries: { staleTime: 60_000, initialData: { name: SECRET } } } })
    const { html } = await get({ client, component: Reads })
    expect(html).toContain('has data')
    expect(html).not.toContain(SECRET)
    expect(entriesOf(html)).toEqual([])
  })

  it('data written outside a request, or by the middleware of this one', async () => {
    const client = newClient()
    client.setQueryData(['me'], { name: SECRET })
    await expectNothingSent({
      client,
      component: () => h('p', null, 'page'),
      middleware: [async () => void (await prefetch(client, { transfer: true })())],
    })
  })
})

describe('never sent: the page does not show it', () => {
  it('a query only a loader fetched', async () => {
    const client = newClient()
    await expectNothingSent({ client, component: () => h('p', null, 'page'), route: { loader: prefetch(client) } })
  })

  describe('only another render of the request reads it', () => {
    /** An e-mail with the visitor's data, built with the page's client. */
    const mail = (client: QueryClient) => renderToString(h(QueryClientProvider, { client }, h(Reads, null)))
    const Public: ComponentFn = () => h('p', null, 'public')
    /** An async component: the renderer awaits it, the component type does not know that. */
    const waits = (render: () => Promise<VNodeChild>) => render as unknown as ComponentFn
    const Slow = waits(async () => {
      await tick(5)

      return h(Reads, null)
    })

    it.each(MODES)('%s: a loader renders an e-mail', async (mode) => {
      const client = newClient()
      const mails: string[] = []
      const loader = async () => {
        await prefetch(client)()
        mails.push(await mail(client))
      }
      await expectNothingSent({ client, mode, component: Public, route: { loader } })
      // It did render the data: the page's client is the one it used.
      expect(mails.join()).toContain('has data')
    })

    it.each(MODES)('%s: a component of the page renders one, or two at once', async (mode) => {
      const client = newClient()
      const Preview = waits(async () => {
        await prefetch(client)()
        const slow = renderToString(h(QueryClientProvider, { client }, h(Slow, null)))
        const both = await Promise.all([slow, mail(client)])

        return h('p', null, String(both.every((m) => m.includes('has data'))))
      })
      const { html } = await get({ client, mode, component: Preview })
      expect(html).toContain('true')
      expect(html).not.toContain(SECRET)
    })

    it('one that a loader started and did not wait for', async () => {
      const client = newClient()
      let done: Promise<string> | undefined
      const Page = waits(async () => {
        await done

        return h('p', null, 'public')
      })
      const loader = async () => {
        await prefetch(client)()
        done = renderToString(h(QueryClientProvider, { client }, h(Slow, null)))
      }
      await expectNothingSent({ client, component: Page, route: { loader } })
      expect(await done).toContain('has data')
    })

    it.each(MODES)('%s: a page that shows the query itself sends it, whatever else reads it', async (mode) => {
      const client = newClient()
      const loader = async () => {
        await prefetch(client)()
        await mail(client)
      }
      const { html } = await get({ client, mode, component: Reads, route: { loader } })
      expect(dataIn(html)).toEqual({ [HASH]: { name: SECRET } })
    })
  })

  it('a query a component used without reading its data', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      route: { loader: prefetch(client) },
      component: () => {
        // The access hands out the signal; only a call reads it.
        const { data, isSuccess } = useMe()
        const allowed = false

        return h('p', null, () => (allowed ? data()?.name : isSuccess() ? 'denied' : 'pending'))
      },
    })
  })

  describe('several queries, shown once each of them has data', () => {
    const mine = { queryKey: ['me'], queryFn: async () => ({ name: SECRET }) }
    const other = { queryKey: ['other'], queryFn: async () => 'o' }
    const waiting = { pending: 'waiting', children: () => 'shown' }
    const uses: [string, () => VNodeChild][] = [
      [
        'data() of useQueries',
        () => {
          const both = useQueries(() => [mine, other])

          return h('p', null, () => (both.data() === undefined ? 'waiting' : 'shown'))
        },
      ],
      ['<Async> over useQueries', () => h(Async, { of: useQueries(() => [mine, other]), ...waiting })],
      ['<Async> over two useQuery', () => h(Async, { of: [useQuery(() => mine), useQuery(() => other)], ...waiting })],
    ]

    it.each(uses)('%s: one of them has none', async (_name, component) => {
      const client = newClient()
      const { html } = await get({ client, component, route: { loader: prefetch(client) } })
      expect(html).toContain('waiting')
      expect(html).not.toContain(SECRET)
      expect(entriesOf(html)).toEqual([])
    })

    it.each(uses)('%s: with data in each, all are sent', async (_name, component) => {
      const client = newClient()
      const loader = async () => {
        await client.prefetchQuery(mine)
        await client.prefetchQuery(other)
      }
      const { html } = await get({ client, component, route: { loader } })
      expect(html).toContain('shown')
      expect(dataIn(html)).toEqual({ [HASH]: { name: SECRET }, '["other"]': 'o' })
    })
  })

  it.each(MODES)('%s: a query that settled after the page showed it pending', async (mode) => {
    const client = newClient()
    async function Later(): Promise<VNodeChild> {
      await tick(20)

      return h(Reads, null)
    }
    const { html } = await get({
      client,
      mode,
      component: () => h('div', null, [h(Reads, null), h(Suspense, { fallback: 'wait' }, h(Later as unknown as ComponentFn, null))]),
    })
    // The first component shows a spinner in the HTML; the browser must start from it too.
    expect(html).toContain('pending')
    expect(html).toContain('has data')
    expect(entriesOf(html)).toEqual([])
  })

  it('a query whose `select` threw: the page shows that error', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      route: { loader: prefetch(client) },
      component: () => {
        const me = useMe({
          select: () => {
            throw new Error('bad shape')
          },
        })

        return h('p', null, () => (me.data() === undefined ? 'no data' : 'has data'))
      },
    })
  })

  it.each(['isPending', 'isFetching', 'status'] as const)('a query that was not there yet when a component read `%s`', async (field) => {
    const client = newClient()
    const Shows: ComponentFn = () => {
      const me = useMe()

      return h('p', null, () => String(me[field]()))
    }
    async function Later(): Promise<VNodeChild> {
      await tick(20)

      return h(Reads, null)
    }
    const { html } = await get({ client, component: () => h('div', null, [h(Shows, null), h(Later as unknown as ComponentFn, null)]) })
    expect(html).toContain('has data')
    expect(entriesOf(html)).toEqual([])
  })

  it.each(['data', 'result'] as const)('newer data than the component shows: `notifyOnChangeProps` left the change out of `%s`', async (field) => {
    const client = newClient()
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, 'before') },
      component: () => {
        const shown = useMe({ notifyOnChangeProps: ['isFetching'] })[field] as () => unknown
        client.setQueryData(['me'], 'after')

        return h('p', null, () => JSON.stringify(shown()))
      },
    })
    expect(html).toContain('before')
    expect(html).not.toContain('after')
    expect(entriesOf(html)).toEqual([])
  })

  it('newer data than the component shows: the hooks wait for a persisted cache', async () => {
    const persister = createSyncStoragePersister({ storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } })
    const provider: typeof QueryClientProvider = (props) =>
      h(PersistQueryClientProvider, { client: props.client, persistOptions: { persister } }, props.children)
    const page = (replace: boolean) => {
      const client = newClient()

      return get({
        client,
        provider,
        route: { loader: prefetch(client, {}, 'before') },
        component: () => {
          const me = useMe()
          const many = useQueries(() => [{ queryKey: ['me'], queryFn: async () => 'x' }])
          if (replace) client.setQueryData(['me'], 'after', { updatedAt: Date.now() + 1000 })

          return h('p', null, () => `${String(me.data())} ${String(many()[0]!.data)}`)
        },
      })
    }
    const kept = await page(false)
    expect(dataIn(kept.html)).toEqual({ [HASH]: 'before' })
    const replaced = await page(true)
    expect(replaced.html).toContain('<p>before before</p>')
    expect(entriesOf(replaced.html)).toEqual([])
  })

  it('data two components saw differently', async () => {
    const client = newClient()
    const Shows: ComponentFn = () => {
      const me = useMe()

      return h('p', null, () => String(me.data()))
    }
    const ShowsNewer: ComponentFn = () => {
      client.setQueryData(['me'], 'after')

      return h(Shows, null)
    }
    const { html } = await get({
      client,
      route: { loader: prefetch(client, {}, 'before') },
      component: () => h('div', null, [h(Shows, null), h(ShowsNewer, null)]),
    })
    expect(html).toContain('<p>before</p>')
    expect(html).toContain('<p>after</p>')
    expect(entriesOf(html)).toEqual([])
  })

  it('placeholder data', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      component: () => {
        const me = useMe({ placeholderData: { name: SECRET }, queryFn: () => new Promise(() => {}) })

        return h('p', null, () => (me.data() ? 'has data' : 'pending'))
      },
    })
  })

  it('data that was replaced after a component read it, or was invalidated', async () => {
    for (const change of [
      (c: QueryClient) => void c.setQueryData(['me'], { name: `${SECRET}-2` }),
      (c: QueryClient) => void c.invalidateQueries({ queryKey: ['me'], refetchType: 'none' }),
    ]) {
      const client = newClient()
      const Changes: ComponentFn = () => {
        change(client)

        return null
      }
      await expectNothingSent({
        client,
        route: { loader: prefetch(client) },
        component: () => h('div', null, [h(Reads, null), h(Changes, null)]),
      })
    }
  })
})

describe('never sent: the query failed', () => {
  it('its first fetch failed: neither the error nor the query', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      route: {
        loader: prefetch(client, {
          transfer: true,
          retry: false,
          queryFn: async () => {
            throw new Error(SECRET)
          },
        }),
      },
      component: () => {
        const me = useMe({ retry: false, retryOnMount: false })

        return h('p', null, () => (me.isError() ? 'failed' : 'ok'))
      },
    })
  })

  it('it was restored as failed, with its old data: not even with `transfer: true`', async () => {
    const client = newClient()
    // As `dehydrate` writes a query whose refetch failed, when an app keeps those. Nothing marks it invalidated.
    const state = {
      data: { name: SECRET },
      dataUpdateCount: 1,
      dataUpdatedAt: Date.now(),
      error: null,
      errorUpdateCount: 1,
      errorUpdatedAt: Date.now(),
      fetchFailureCount: 1,
      fetchFailureReason: null,
      fetchMeta: null,
      isInvalidated: false,
      fetchStatus: 'idle' as const,
    }
    const pageOf = (status: 'success' | 'error') =>
      get({
        client,
        component: () => h('p', null, 'page'),
        route: {
          loader: async () => {
            const queries = [{ queryKey: ['me'], queryHash: HASH, state: { ...state, status }, dehydratedAt: Date.now() }]
            hydrate(client, { mutations: [], queries } as DehydratedState, { defaultOptions: { queries: { transfer: true } as object } })
          },
        },
      })
    expect(dataIn((await pageOf('success')).html)).toEqual({ [HASH]: { name: SECRET } })
    expect((await pageOf('error')).html).not.toContain(SECRET)
  })

  it('a later fetch failed: the data it still holds is not sent', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      component: Reads,
      route: {
        loader: async () => {
          await prefetch(client)()
          await client
            .fetchQuery({ queryKey: ['me'], staleTime: 0, retry: false, queryFn: () => Promise.reject(new Error('gone')) })
            .catch(() => {})
        },
      },
    })
  })
})

describe('never sent: the app said no', () => {
  it('`transfer: false` on any use of the query wins, also over `transfer: true`', async () => {
    const uses: Array<[loader: object, component: object]> = [
      [{ transfer: false }, {}],
      [{ transfer: true }, { transfer: false }],
      [{}, { transfer: false }],
    ]
    for (const [inLoader, inComponent] of uses) {
      const client = newClient()
      await expectNothingSent({
        client,
        route: { loader: prefetch(client, inLoader) },
        component: () => {
          const me = useMe(inComponent)

          return h('p', null, () => (me.data() ? 'has data' : 'pending'))
        },
      })
    }
  })

  it('an opt-out outlives the query: removed and fetched again, it is still out', async () => {
    const client = newClient()
    await expectNothingSent({
      client,
      component: Reads,
      route: {
        loader: async () => {
          await prefetch(client, { transfer: false })()
          client.removeQueries({ queryKey: ['me'] })
          await prefetch(client)()
        },
      },
    })
  })

  it("the client's own `shouldDehydrateQuery` refuses it", async () => {
    const client = newClient({ defaultOptions: { dehydrate: { shouldDehydrateQuery: (q) => q.queryKey[0] !== 'me' } } })
    await expectNothingSent({ client, component: Reads, route: { loader: prefetch(client) } })
  })

  it.each([
    ['undefined, as of a `meta` that is not there', undefined, false],
    ['null', null, false],
    ['0', 0, false],
    ["''", '', false],
    ['false', false, false],
    ['true', true, true],
  ])('`shouldDehydrateQuery` that answers %s: as in TanStack, only a yes sends', async (_name, answer, sent) => {
    const client = newClient({ defaultOptions: { dehydrate: { shouldDehydrateQuery: () => answer as boolean } } })
    const { html } = await get({ client, component: Reads, route: { loader: prefetch(client) } })
    expect(dataIn(html)).toEqual(sent ? { [HASH]: { name: SECRET } } : {})
    expect(html.includes(SECRET)).toBe(sent)
  })

  it.each([
    ['null', null, false],
    ['0', 0, false],
    ['a function', () => false, false],
    ['undefined: not set', undefined, true],
  ])('`transfer` of untyped code, %s', async (_name, transfer, sent) => {
    const client = newClient()
    const { html } = await get({ client, component: Reads, route: { loader: prefetch(client, { transfer }) } })
    expect(html.includes(SECRET)).toBe(sent)
  })

  it('a `transferKey` that is no name', async () => {
    const client = newClient({ transferKey: null as unknown as string })
    await expectNothingSent({ client, component: Reads, route: { loader: prefetch(client) } })
  })

  it('`transferKey: false`', async () => {
    const client = newClient({ transferKey: false })
    await expectNothingSent({ client, component: Reads, route: { loader: prefetch(client) } })
  })
})

describe('never sent: its user signed out in this request', () => {
  it.each(MODES)('%s: what was fetched for him, nor an answer that comes later; the next user gets his own', async (mode) => {
    const client = newClient()
    let answer!: (data: unknown) => void
    const slow = new Promise<unknown>((resolve) => (answer = resolve))
    const Page = (async () => {
      const send = { transfer: true }
      await prefetch(client, send)()
      const late = client.prefetchQuery({ queryKey: ['late'], queryFn: () => slow, ...send })
      await resetScope('user')
      answer({ name: SECRET })
      await late
      await prefetch(client, send, { name: 'ben' })()

      return h('p', null, 'signed out')
    }) as unknown as ComponentFn
    const { html } = await get({ client, mode, component: Page })
    expect(html).toContain('signed out')
    expect(html).not.toContain(SECRET)
    expect(dataIn(html)).toEqual({ [HASH]: { name: 'ben' } })
  })
})

describe('never sent: JSON would change it', () => {
  it('is left out, with the reason and the way out', async () => {
    const client = newClient()
    await expectNothingSent({ client, component: Reads, route: { loader: prefetch(client, {}, { name: SECRET, tags: [{ at: new Date(0) }] }) } })
    expect(warnings().find((m) => m.includes('was not sent with the page'))).toContain('(data.tags[0].at: Date)')
  })

  it.each([
    ['a Date', new Date(0), '(queryKey[1]: Date)'],
    ['undefined', undefined, '(queryKey[1]: undefined)'],
    ['NaN', Number.NaN, '(queryKey[1]: NaN)'],
  ])('nor a query with %s in its key, which would reach the queryFn as something else', async (_name, part, fault) => {
    const client = newClient()
    const queryKey = ['me', part]
    await expectNothingSent({
      client,
      route: { loader: prefetch(client, { queryKey }) },
      component: () => {
        const me = useMe({ queryKey })

        return h('p', null, () => (me.data() ? 'has data' : 'pending'))
      },
    })
    expect(warnings().find((m) => m.includes('was not sent with the page'))).toContain(fault)
  })

  it.each([
    ['a Date', { a: new Date(0) }, '.a: Date'],
    ['a Map', { a: new Map() }, '.a: Map'],
    ['a class instance', { a: new (class User {})() }, '.a: User'],
    ['an instance of a class without a name', { a: new (class {})() }, '.a: a class instance'],
    ['NaN', [1, Number.NaN], '[1]: NaN'],
    ['a BigInt', { a: 1n }, '.a: bigint'],
    ['a function', { a: () => {} }, '.a: function'],
    ['undefined in an array', [undefined], '[0]: undefined'],
    ['a symbol key', { [Symbol('s')]: 1 }, ': a symbol key'],
  ])('%s', (_name, value, fault) => {
    expect(jsonFault(value)).toBe(fault)
  })

  it('a circular reference, but not the same object twice', () => {
    const loop: { self?: object } = {}
    loop.self = loop
    expect(jsonFault(loop)).toBe('.self: a circular reference')
    const twice = { x: 1 }
    expect(jsonFault({ a: twice, b: twice })).toBeNull()
  })

  it('what JSON keeps passes, an `undefined` property included', () => {
    const value = { a: [1, 'x', null, true, { b: undefined }], c: Object.assign(Object.create(null) as object, { d: 1 }) }
    expect(jsonFault(value)).toBeNull()
  })
})

describe('one query the app\'s own functions fail on', () => {
  it.each([
    ['serializeData', { serializeData: (d: unknown) => (d === SECRET ? JSON.parse(String(d)) : d) as unknown }],
    [
      'shouldDehydrateQuery',
      {
        shouldDehydrateQuery: (q: { queryKey: readonly unknown[] }) => {
          if (q.queryKey[0] === 'me') throw new Error('no')

          return true
        },
      },
    ],
  ])('%s throws: it stays on the server, with an error that names it; the others are sent', async (_name, dehydrate) => {
    const client = newClient({ defaultOptions: { dehydrate } })
    const { html } = await get({
      client,
      route: {
        loader: async () => {
          await prefetch(client, {}, SECRET)()
          await client.ensureQueryData({ queryKey: ['other'], queryFn: async () => 'fine', transfer: true })
        },
      },
      component: Reads,
    })
    expect(dataIn(html)).toEqual({ '["other"]': 'fine' })
    expect(html).not.toContain(SECRET)
    expect(String(error.mock.calls[0]?.[0])).toContain(HASH)
  })
})

// ─── One visitor's data ─────────────────────────────────────────────────────

describe('each page carries only its own request', () => {
  it.each(MODES)('%s: two requests at once, one client, one key', async (mode) => {
    const client = newClient()
    const whoOf = (ctx: { query: Record<string, string> }) => ctx.query.who!
    const route = {
      loader: async (ctx: { query: Record<string, string> }) => {
        const who = whoOf(ctx)
        await tick(who === 'alice' ? 20 : 1)
        await client.prefetchQuery({ queryKey: ['me'], queryFn: async () => ({ name: who }) })
        await tick(who === 'alice' ? 1 : 20)
      },
    } as Omit<RouteRecord, 'path' | 'component'>
    const [alice, bob] = await Promise.all(
      ['alice', 'bob'].map((who) => get({ client, mode, component: Reads, route, url: `http://x/?who=${who}` })),
    )
    expect(dataIn(alice!.html)).toEqual({ [HASH]: { name: 'alice' } })
    expect(dataIn(bob!.html)).toEqual({ [HASH]: { name: 'bob' } })
    expect(alice!.html).not.toContain('bob')
    expect(bob!.html).not.toContain('alice')
  })

  it('outside a request the producer has nothing, whatever the client holds', () => {
    const client = newClient()
    client.setQueryData(['me'], { name: SECRET })
    const produce = _transferProducers().get('query')!
    expect([...(produce({ complete: true, loaderData: null }) ?? [])]).toEqual([])
  })
})

describe('more than one client', () => {
  const both = (a: QueryClient, b: QueryClient): PageOptions => ({
    client: a,
    component: () => h('div', null, [h(Reads, null), h(QueryClientProvider, { client: b }, h(Reads, null))]),
    route: {
      loader: async () => {
        await prefetch(a, {}, 'from a')()
        await prefetch(b, {}, 'from b')()
      },
    },
  })

  it('each with its own transferKey: each gets its own data', async () => {
    const { html } = await get(both(newClient(), newClient({ transferKey: 'admin' })))
    expect(dataIn(html)).toEqual({ [HASH]: 'from a' })
    expect(dataIn(html, 'query:admin')).toEqual({ [HASH]: 'from b' })
  })

  it('two under one key: neither is sent, and dev says what to do', async () => {
    const { html } = await get(both(newClient(), newClient()))
    expect(entriesOf(html)).toEqual([])
    expect(warnings().find((m) => m.includes('Two QueryClients on one page'))).toContain('transferKey')
  })

  it('two under one name of their own: the warning says which name', async () => {
    const { html } = await get(both(newClient({ transferKey: 'admin' }), newClient({ transferKey: 'admin' })))
    expect(entriesOf(html)).toEqual([])
    expect(warnings().find((m) => m.includes('Two QueryClients on one page'))).toContain('the transferKey "admin"')
  })
})

// ─── Dev help ───────────────────────────────────────────────────────────────

describe('dev warnings', () => {
  it('a loader that returns the data the query sends', async () => {
    const client = newClient()
    const { html } = await get({
      client,
      component: Reads,
      route: { loader: () => client.ensureQueryData({ queryKey: ['me'], queryFn: async () => ({ name: 'ann' }) }) },
    })
    expect(html.split('"ann"').length - 1).toBe(2)
    expect(warnings().find((m) => m.includes('twice'))).toContain("query({ ...options, staleTime: 'static' })")
  })

  it('a page with a lot of query data, with its largest queries', async () => {
    const client = newClient()
    await get({ client, component: Reads, route: { loader: prefetch(client, {}, 'x'.repeat(100_000)) } })
    expect(warnings().find((m) => m.includes('KB of query data'))).toContain('["me"] (98 KB)')
  })

  it('an ordinary page warns about nothing', async () => {
    const client = newClient()
    await get({ client, component: Reads, route: { loader: prefetch(client, {}, { name: 'ann' }) } })
    expect(warnings()).toEqual([])
    expect(error).not.toHaveBeenCalled()
  })
})
