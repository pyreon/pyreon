// @vitest-environment node
//
// #5132: a route loader that reads `ctx.request` depends on the visitor (a
// cookie, `Authorization`, any header), exactly like a render that calls
// `currentRequest()` or `useCookie`. It used to receive the `Request` object
// directly, so nothing marked the render per-visitor: under ISR's default key
// an anonymous render was stored, and a signed-in visitor got it as a HIT
// (their own state never showed).
//
// Now `ctx.request` is an accessor that marks the request when read during a
// page render. A loader that never reads it leaves the page cacheable, and
// nothing the framework does on the loader's behalf reads it.
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import { RouterView, useLoaderData } from '@pyreon/router'
import { _openHandlerScope } from '@pyreon/runtime-server/internal'
import { createHandler, prerender } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import { renderRouteOgSvg } from '../og-route'

/** What the page renders: its loader's data. */
const Show: ComponentFn = () => {
  const data = useLoaderData<string>()

  return h('p', null, () => `data=${data()}`)
}

const Layout: ComponentFn = () => h('main', null, h(RouterView, null))

const who = (request: Request | undefined): string => (request?.headers.get('cookie')?.includes('sid=') ? 'signed-in' : 'anonymous')

/** Loaders that read nothing of the request (and count their runs). */
const runs = { plain: 0 }

const routes: RouteRecord[] = [
  // Reads the visitor's cookie.
  { path: '/reads', component: Show, loader: async ({ request }: LoaderContext) => who(request) },
  // Reads only the request's URL: still a read of the request (as `currentRequest()`).
  { path: '/url', component: Show, loader: async (ctx: LoaderContext) => new URL(ctx.request?.url ?? 'http://x/').pathname },
  // Reads it only after an await.
  {
    path: '/late',
    component: Show,
    loader: async (ctx: LoaderContext) => {
      await new Promise((r) => setTimeout(r, 2))
      return who(ctx.request)
    },
  },
  // A server loader (the SSR pass runs `serverLoader` where a record has one).
  { path: '/server', component: Show, serverLoader: async (ctx: LoaderContext) => who(ctx.request) },
  // A server loader that reads nothing of the request.
  { path: '/server-plain', component: Show, serverLoader: async ({ params }: LoaderContext) => `plain:${Object.keys(params).length}` },
  // Nested: the LAYOUT reads the request, the child does not.
  {
    path: '/nested',
    component: Layout,
    loader: async ({ request }: LoaderContext) => who(request),
    children: [{ path: 'child', component: Show, loader: async () => 'child' }],
  },
  // Reads nothing of the request: params, query, signal only.
  {
    path: '/plain/:id',
    component: Show,
    loader: async ({ params, query, signal }: LoaderContext) => {
      runs.plain++
      return `${params.id}:${query.q ?? ''}:${signal.aborted}`
    },
  },
]

const App: ComponentFn = () => h(RouterView, null)

const anonymous = (path: string) => new Request(`http://x${path}`)
const signedIn = (path: string) => new Request(`http://x${path}`, { headers: { cookie: 'sid=alice' } })

const bodyOf = (html: string): string => html.match(/<p>[^<]*<\/p>/)?.[0] ?? html.slice(0, 160)

interface Seen {
  body: string
  isr: string | null
  cache: string | null
  perVisitor: string | null
}

async function seen(res: Response): Promise<Seen> {
  return {
    body: bodyOf(await res.text()),
    isr: res.headers.get('x-isr-cache'),
    cache: res.headers.get('cache-control'),
    perVisitor: res.headers.get('x-pyreon-per-visitor'),
  }
}

const ISR_ENTRIES = {
  'zero isr string': () => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } } }),
  'zero isr stream': () => createServer({ routes, config: { mode: 'isr', ssr: { mode: 'stream' }, isr: { revalidate: 60 } } }),
  'createISRHandler(createHandler string)': () => createISRHandler(createHandler({ App, routes }), { revalidate: 60 }),
  'createISRHandler(createHandler stream)': () =>
    createISRHandler(createHandler({ App, routes, mode: 'stream' }), { revalidate: 60 }),
} as const

type IsrEntry = keyof typeof ISR_ENTRIES

afterEach(() => {
  vi.restoreAllMocks()
  runs.plain = 0
})

describe.each(Object.keys(ISR_ENTRIES) as IsrEntry[])('%s', (entry) => {
  it.each(['/reads', '/late', '/server', '/nested/child'])(
    '%s: anonymous, then signed in: the anonymous render is not stored, the visitor sees their own state',
    async (path) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const handler = ISR_ENTRIES[entry]()
      const first = await seen(await handler(anonymous(path)))
      const second = await seen(await handler(signedIn(path)))
      const third = await seen(await handler(anonymous(path)))

      const own = path === '/nested/child' ? ['<p>data=child</p>'] : ['<p>data=anonymous</p>', '<p>data=signed-in</p>']
      if (path === '/nested/child') {
        // The layout's data is in the page too: the visitor's own.
        expect(second.body).toBe('<p>data=child</p>')
      } else {
        expect([first.body, second.body, third.body]).toEqual([own[0], own[1], own[0]])
      }
      for (const s of [first, second, third]) {
        expect(s.isr).toBe('BYPASS')
        expect(s.perVisitor).toBe('locals')
        expect(s.cache ?? '').not.toMatch(/public|s-maxage/)
      }
    },
  )

  it('a loader that reads only the request URL marks the page too (a read of the request, as currentRequest())', async () => {
    const handler = ISR_ENTRIES[entry]()
    const first = await seen(await handler(anonymous('/url')))
    const second = await seen(await handler(anonymous('/url')))
    expect(first.body).toBe('<p>data=/url</p>')
    expect([first.isr, second.isr]).toEqual(['BYPASS', 'BYPASS'])
  })

  it('a loader that never reads the request is stored and HITs, also for a later signed-in visitor of a public page', async () => {
    const handler = ISR_ENTRIES[entry]()
    const first = await seen(await handler(anonymous('/plain/7?q=a')))
    const second = await seen(await handler(anonymous('/plain/7?q=a')))
    expect(first.body).toBe('<p>data=7:a:false</p>')
    expect([first.isr, second.isr]).toEqual(['MISS', 'HIT'])
    expect(first.perVisitor).toBeNull()
    expect(runs.plain).toBe(1)
  })

  it('a server loader that never reads the request is stored and HITs', async () => {
    const handler = ISR_ENTRIES[entry]()
    const first = await seen(await handler(anonymous('/server-plain')))
    const second = await seen(await handler(anonymous('/server-plain')))
    expect(first.body).toBe('<p>data=plain:0</p>')
    expect([first.isr, second.isr]).toEqual(['MISS', 'HIT'])
  })
})

describe('a custom ISR cacheKey', () => {
  it('a page whose loader read the request is still never stored, as for currentRequest() (the mark wins over any key)', async () => {
    const cacheKey = (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}`
    const handler = createISRHandler(createHandler({ App, routes }), { revalidate: 60, cacheKey })
    const results = [await seen(await handler(signedIn('/reads'))), await seen(await handler(signedIn('/reads')))]
    expect(results.map((r) => r.body)).toEqual(['<p>data=signed-in</p>', '<p>data=signed-in</p>'])
    expect(results.map((r) => r.isr)).toEqual(['BYPASS', 'BYPASS'])
  })

  it('a page whose loader never read it is cached per key as before', async () => {
    const cacheKey = (req: Request) => `${new URL(req.url).pathname}::${req.headers.get('cookie') ?? ''}`
    const handler = createISRHandler(createHandler({ App, routes }), { revalidate: 60, cacheKey })
    const results = [await seen(await handler(signedIn('/plain/1'))), await seen(await handler(signedIn('/plain/1')))]
    expect(results.map((r) => r.isr)).toEqual(['MISS', 'HIT'])
  })
})

describe('plain SSR (no ISR)', () => {
  it.each(['string', 'stream'] as const)('createHandler %s: a page whose loader read the request is private', async (mode) => {
    const handler = createHandler({ App, routes, mode })
    const read = await seen(await handler(signedIn('/reads')))
    expect(read.body).toBe('<p>data=signed-in</p>')
    expect(read.perVisitor).toBe('locals')
    const plain = await seen(await handler(anonymous('/plain/1')))
    expect(plain.perVisitor).toBeNull()
  })
})

describe('the data endpoint (client navigation)', () => {
  const handler = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } })
  const data = (path: string, cookie?: string) =>
    handler(new Request(`http://x/_pyreon/data?path=${encodeURIComponent(path)}`, cookie ? { headers: { cookie } } : {}))

  it('a server loader that reads the request: the visitor’s data, and its answer is marked per-visitor', async () => {
    const res = await data('/server', 'sid=alice')
    expect(await res.text()).toBe('{"data":{"0":"signed-in"}}')
    expect(res.headers.get('x-pyreon-per-visitor')).toBe('locals')
    expect(res.headers.get('cache-control')).toMatch(/^private/)
  })

  it('a server loader that does not read it: not marked', async () => {
    const res = await data('/server-plain')
    expect(await res.text()).toBe('{"data":{"0":"plain:0"}}')
    expect(res.headers.get('x-pyreon-per-visitor')).toBeNull()
  })
})

describe('OG images (the page loaders run with the caller’s request)', () => {
  const ogRoutes: RouteRecord[] = [
    {
      path: '/card',
      component: Show,
      loader: async ({ request }: LoaderContext) => who(request),
      og: async () => ({ data }: { data: string }) => h('svg', null, h('text', null, data)),
    } as RouteRecord,
    {
      path: '/card-plain',
      component: Show,
      loader: async () => 'plain',
      og: async () => ({ data }: { data: string }) => h('svg', null, h('text', null, data)),
    } as RouteRecord,
  ]

  it.each([
    ['/card', true],
    ['/card-plain', false],
  ] as const)('%s: per-visitor = %s', async (path, marked) => {
    const req = signedIn(`/_zero/og${path}.png`)
    const scope = _openHandlerScope(req)
    try {
      const svg = await scope.run(() => renderRouteOgSvg(ogRoutes, path, req))
      expect(svg).toContain(marked ? 'signed-in' : 'plain')
      expect(scope.perVisitor).toBe(marked)
    } finally {
      scope.release()
    }
  })
})

describe('SSG prerender (no real visitor)', () => {
  it('@pyreon/server prerender writes the same HTML for a loader that reads its synthetic request', async () => {
    const pages: Record<string, string> = {}
    const result = await prerender({
      handler: createHandler({ App, routes }),
      paths: ['/reads', '/plain/1'],
      outDir: '/nonexistent-never-written',
      onPage: (path, html) => {
        pages[path] = bodyOf(html)
        return false
      },
    })
    expect(result.errors).toEqual([])
    expect(pages).toEqual({ '/reads': '<p>data=anonymous</p>', '/plain/1': '<p>data=1::false</p>' })
  })
})
