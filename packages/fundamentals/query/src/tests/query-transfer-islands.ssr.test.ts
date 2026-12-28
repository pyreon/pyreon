// @vitest-environment node
/**
 * Islands and the query data a page sends (`request-transfer.ts`): a query
 * goes into the page only if code that runs in the BROWSER calls its hook and
 * reads its data. A `hydrate: 'never'` island loads no code; on a page that
 * loads only its islands (`meta.hydrate: 'islands'`) neither does the route or
 * its layout. Nobody there could ask for the data, so its presence in the HTML
 * would show a visitor more than the page does.
 *
 * Every case runs on both kinds of page, in string and stream mode. The query
 * holds a name that the page may show and a `cost` that no component shows:
 * the cost is in the document once if the query was sent, and else not at all.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { _rp, createContext, ErrorBoundary, h, provide, Suspense, useContext } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler, type HydrationStrategy, island } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, useQueries, useQuery, type UseQueryResult } from '../index'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const COST = 'C0ST-ONLY-ON-THE-SERVER'
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Stock {
  name: string
  cost: string
}

const stock = { queryKey: ['stock'], queryFn: async (): Promise<Stock> => ({ name: 'a chair', cost: COST }) }
const useStock = () => useQuery(() => stock)

/** How often the cost is in the document of a page whose loader fetched the query. */
async function timesSent(o: {
  component: ComponentFn
  layout?: ComponentFn
  islandsOnly: boolean
  mode: 'string' | 'stream'
  transfer?: boolean
}): Promise<{ times: number; html: string }> {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  const page: RouteRecord = {
    path: '/',
    component: o.component,
    loader: async () => {
      await client.query({ ...stock, staleTime: 'static', ...(o.transfer ? { transfer: true } : {}) })
    },
    ...(o.islandsOnly ? { meta: { hydrate: 'islands' } as never } : {}),
  }
  const handler = createHandler({
    App: () => h(QueryClientProvider, { client }, h(RouterView, null)),
    routes: o.layout ? [{ path: '/', component: o.layout, children: [page] }] : [page],
    mode: o.mode,
    template: TEMPLATE,
    clientEntry: false,
  })
  const res = await handler(new Request('http://x/'))
  const html = await res.text()
  expect(res.status).toBe(200)

  return { times: html.split(COST).length - 1, html }
}

let islands = 0

/** `component` as an island, whose chunk takes `ms` to load. */
const isle = <P extends Props>(hydrate: HydrationStrategy, component: (props: P) => VNodeChild, ms = 0): ComponentFn<P> =>
  island<P>(
    async () => {
      await tick(ms)

      return { default: component as ComponentFn<P> }
    },
    { name: `Isle${islands++}`, hydrate },
  )

const Reads = (): VNodeChild => {
  const q = useStock()

  return h('p', null, () => q.data()?.name)
}

const Title = (props: { title?: string }): VNodeChild => h('b', null, () => props.title)
const Children = (props: { children?: VNodeChild }): VNodeChild => h('b', null, props.children)
const Calls = (props: { label?: () => string | undefined }): VNodeChild => h('b', null, () => props.label?.())
const SharedOptions = createContext<typeof stock | null>(null)
const Shared = createContext<{ query: UseQueryResult<Stock>; pick?: (key: string) => void } | null>(null)

/** [what the page does, its component, is it sent by an ordinary page, and by one that loads only its islands] */
const CASES: Array<[string, component: () => VNodeChild, ordinary: boolean, islandsOnly: boolean]> = [
  ['the route reads it', Reads, true, false],
  ...(['load', 'idle', 'visible', 'interaction', 'media(print)'] as const).map(
    (hydrate): (typeof CASES)[number] => [`an island (${hydrate}) reads it`, () => h(isle(hydrate, Reads), null), true, true],
  ),
  ['a never island reads it', () => h(isle('never', Reads), null), false, false],
  ['a never island reads it by `useQueries`', () => h(isle('never', () => {
    const all = useQueries(() => [stock])

    return h('p', null, () => all()[0]?.data?.name)
  }), null), false, false],
  ['a never island reads it through a computed', () => h(isle('never', () => {
    const q = useStock()
    const name = computed(() => q.data()?.name)

    return h('p', null, () => name())
  }), null), false, false],
  ['a never island reads it after waiting', () => h(isle('never', (async () => {
    const q = useStock()
    await tick(5)

    return h('p', null, q.data()?.name)
  }) as unknown as () => VNodeChild), null), false, false],
  ['a slow never island reads it inside Suspense', () =>
    h('main', null, h(Suspense, { fallback: h('i', null) }, h(isle('never', Reads, 10), null)), h('p', null)), false, false],
  ['an island inside a never island reads it', () => h(isle('never', () => h(isle('load', Reads), null)), null), false, false],
  ['a never island inside an island reads it', () => h(isle('load', () => h(isle('never', Reads), null)), null), false, false],

  // The same query, read where code runs and where none does: sent once, whoever reads first.
  ['a never island reads it, then an island', () => h('main', null, h(isle('never', Reads), null), h(isle('load', Reads, 5), null)), true, true],
  ['an island reads it, then a never island', () => h('main', null, h(isle('load', Reads), null), h(isle('never', Reads, 8), null)), true, true],
  ['the route reads it, then an island', () => h('main', null, h(Reads, null), h(isle('load', Reads, 5), null)), true, true],
  ['an island reads it, then the route', () => h('main', null, h(isle('load', Reads), null), h(Reads, null)), true, true],

  // The route's query, read for or inside an island. The browser gets the island's props, never the query.
  // A never island has no props in the page: its server render reads the field, and nothing in the browser does.
  ...(['load', 'never'] as const).flatMap((hydrate): typeof CASES => [
    [`the route passes a field to an island (${hydrate})`, () => {
      const q = useStock()

      return h(isle(hydrate, Title), { title: _rp(() => q.data()?.name) as unknown as string })
    }, hydrate !== 'never', false],
    [`the route reads it in a child of an island (${hydrate})`, () => {
      const q = useStock()

      return h(isle(hydrate, Children), null, () => q.data()?.name)
    }, false, false],
    [`a component that is a child of an island (${hydrate}) reads it`, () => h(isle(hydrate, Children), null, h(Reads, null)), false, false],
    [`the route passes a function that reads it to an island (${hydrate})`, () => {
      const q = useStock()

      return h(isle(hydrate, Calls), { label: () => q.data()?.name })
    }, false, false],
  ]),
  ['the route provides it, an island reads it', () => {
    provide(Shared, { query: useStock() })

    return h(isle('load', () => {
      const shared = useContext(Shared)

      return h('p', null, () => shared?.query.data()?.name)
    }), null)
  }, true, false],
  ['the route provides it, an island selects and reads it', () => {
    const key = signal('other')
    const query = useQuery(() => (key() === 'stock' ? stock : { queryKey: [key()], queryFn: async () => ({ name: '', cost: '' }) }))
    provide(Shared, { query, pick: (next) => key.set(next) })

    return h(isle('load', () => {
      const shared = useContext(Shared)
      shared?.pick?.('stock')

      return h('p', null, () => shared?.query.data()?.name)
    }), null)
  }, true, false],
  // Known limit: on a page that loads only its islands the browser has no route to provide the options, so the island
  // cannot ask for this query there. The server cannot tell where an island's options came from.
  ['the route provides the options, an island calls the hook with them', () => {
    provide(SharedOptions, stock)

    return h(isle('load', () => {
      const options = useContext(SharedOptions)!
      const query = useQuery(() => options)

      return h('p', null, () => query.data()?.name)
    }), null)
  }, true, true],
  ['an island that throws reads it, the page shows a fallback', () =>
    h(ErrorBoundary, { fallback: () => h('i', null, 'failed') }, h(isle('load', () => {
      useStock().data()
      throw new Error('broken')
    }), null)), false, false],
]

describe.each(['string', 'stream'] as const)('%s', (mode) => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it.each(CASES)('an ordinary page: %s', async (_name, component, sent) => {
    expect((await timesSent({ component, islandsOnly: false, mode })).times).toBe(sent ? 1 : 0)
  })

  it.each(CASES)('a page that loads only its islands: %s', async (_name, component, _ordinary, sent) => {
    expect((await timesSent({ component, islandsOnly: true, mode })).times).toBe(sent ? 1 : 0)
  })

  it('the layout reads it: sent by an ordinary page, not by one that loads only its islands', async () => {
    const layout: ComponentFn = () => h('main', null, h(Reads, null), h(RouterView, null))
    const component: ComponentFn = () => h('p', null, 'page')
    const ordinary = await timesSent({ component, layout, islandsOnly: false, mode })
    const islandsOnly = await timesSent({ component, layout, islandsOnly: true, mode })
    for (const { html } of [ordinary, islandsOnly]) expect(html).toContain('a chair')
    expect([ordinary.times, islandsOnly.times]).toEqual([1, 0])
  })

  it('`transfer: true` sends it in any case', async () => {
    for (const component of [Reads, isle('never', Reads)] as ComponentFn[]) {
      expect((await timesSent({ component, islandsOnly: true, mode, transfer: true })).times).toBe(1)
    }
  })

  it('pages of both kinds at once: each by its own rule', async () => {
    const kinds = Array.from({ length: 12 }, (_, i) => i % 2 === 0)
    const pages = await Promise.all(kinds.map((islandsOnly) => timesSent({ component: Reads, islandsOnly, mode })))
    expect(pages.map(({ times }) => times === 0)).toEqual(kinds)
  })
})
