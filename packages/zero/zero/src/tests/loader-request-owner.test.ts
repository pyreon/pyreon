// @vitest-environment node
//
// #5132 review: reading a loader's `ctx.request` marks the request whose data
// it returns, not only whichever request happens to be running when the read
// happens. A loader that hands its context to shared code read it elsewhere:
//
//   - a module-level batcher whose flush timer ANOTHER request set (the read
//     runs in that request's frame);
//   - a worker started at module load (the read runs in no request at all).
//
// The page holding the visitor's data used to be stored unmarked, and the next
// anonymous visitor got it as a HIT, also under a pathname `cacheKey`. Also:
// assigning `ctx.request` works (it threw), and `isPreview(ctx)` after such an
// assignment does not trust an unverified request; the unmarked preview probe
// answers only for zero's own preview set.
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import { useLoaderData } from '@pyreon/router'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createPreviewHandler, isPreview, previewMiddleware } from '../preview'
import type { ZeroConfig } from '../types'

const Show: ComponentFn = () => {
  const data = useLoaderData<string>()

  return h('p', null, () => `data=${data()}`)
}

const userOf = (request: Request | undefined): string =>
  request?.headers.get('x-user') ?? /sid=(\w+)/.exec(request?.headers.get('cookie') ?? '')?.[1] ?? 'anon'

// A batcher: the first caller's request sets the flush timer; the flush reads
// every queued context in THAT request's frame.
let batch: { ctx: LoaderContext; done: (v: string) => void }[] | null = null

const viaBatch = (ctx: LoaderContext): Promise<string> =>
  new Promise((done) => {
    if (!batch) {
      batch = []
      setTimeout(() => {
        const queued = batch!
        batch = null
        for (const item of queued) item.done(userOf(item.ctx.request))
      }, 5)
    }
    batch.push({ ctx, done })
  })

// A worker started at module load: it reads contexts outside any request.
const jobs: { ctx: LoaderContext; done: (v: string) => void }[] = []

const worker = setInterval(() => {
  for (const job of jobs.splice(0)) job.done(userOf(job.ctx.request))
}, 3)

afterAll(() => clearInterval(worker))
const viaWorker = (ctx: LoaderContext): Promise<string> => new Promise((done) => jobs.push({ ctx, done }))

const loggedIn = new WeakSet<Request>()
const PROBE = Symbol.for('pyreon.loaderRequestIn')

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
const routes: RouteRecord[] = [
  { path: '/batch/:id', component: Show, loader: viaBatch },
  { path: '/worker', component: Show, loader: viaWorker },
  {
    path: '/assign',
    component: Show,
    loader: async (ctx: LoaderContext) => {
      ctx.request = new Request('http://x/rewritten', { headers: { 'x-user': 'rewritten' } })
      return `${isPreview(ctx) ? 'DRAFT' : 'published'}:${userOf(ctx.request)}`
    },
  },
  {
    path: '/assign-only',
    component: Show,
    loader: async (ctx: LoaderContext) => {
      ctx.request = new Request('http://x/rewritten')
      return 'assigned'
    },
  },
  {
    path: '/member',
    component: Show,
    loader: async (ctx: LoaderContext) => {
      const probe = (ctx as unknown as Record<symbol, (set: WeakSet<Request>) => boolean>)[PROBE]
      return probe?.(loggedIn) ? 'member-content' : 'public-content'
    },
  },
]

const SECRET = 's'.repeat(32)
const TOKEN = 't'.repeat(32)

const mk = (isr: NonNullable<ZeroConfig['isr']> = { revalidate: 60 }) =>
  createServer({
    routes,
    config: { mode: 'isr', ssr: { mode: 'string' }, isr },
    middleware: [
      previewMiddleware({ secret: SECRET }),
      (ctx) => {
        if (ctx.req.headers.get('x-user')) loggedIn.add(ctx.req)
      },
    ],
  })

const R = (path: string, headers: Record<string, string> = {}) => new Request(`http://x${path}`, { headers })

async function seen(res: Response): Promise<[string | null, string | undefined]> {
  return [res.headers.get('x-isr-cache'), (await res.text()).match(/data=[^<]*/)?.[0]]
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

describe('the request whose data the loader read is marked, wherever the read happens', () => {
  it('a batcher flushed from another request: Bob’s page is never stored, a later visitor gets their own', async () => {
    const s = mk()
    const [anon, bob] = await Promise.all([s(R('/batch/1')), s(R('/batch/2', { 'x-user': 'bob' }))])
    expect((await seen(anon))[1]).toBe('data=anon')
    expect(await seen(bob)).toEqual(['BYPASS', 'data=bob'])
    const later = await seen(await s(R('/batch/2')))
    expect(later[1]).toBe('data=anon')
    expect(later[0]).not.toBe('HIT')
  })

  it('a worker started at module load: a single visitor’s page is never stored', async () => {
    const s = mk()
    expect(await seen(await s(R('/worker', { 'x-user': 'bob' })))).toEqual(['BYPASS', 'data=bob'])
    const anon = await seen(await s(R('/worker')))
    expect(anon[1]).toBe('data=anon')
    expect(anon[0]).not.toBe('HIT')
  })

  it('the worker with a session cookie and a pathname cacheKey: Alice’s page never reaches an anonymous visitor', async () => {
    const s = mk({ revalidate: 60, cacheKey: (r: Request) => new URL(r.url).pathname })
    expect((await seen(await s(R('/worker?utm=1', { cookie: 'sid=alice' }))))[1]).toBe('data=alice')
    const anon = await seen(await s(R('/worker')))
    expect(anon[1]).toBe('data=anon')
    expect(anon[0]).not.toBe('HIT')
  })
})

describe('assigning ctx.request', () => {
  it('works, and reading it back marks the page', async () => {
    const s = mk()
    expect(await seen(await s(R('/assign')))).toEqual(['BYPASS', 'data=published:rewritten'])
  })

  it('an assignment that is never read back leaves the page cacheable', async () => {
    const s = mk()
    expect(await seen(await s(R('/assign-only')))).toEqual(['MISS', 'data=assigned'])
    expect(await seen(await s(R('/assign-only')))).toEqual(['HIT', 'data=assigned'])
  })

  it('isPreview(ctx) after an assignment does not trust the unverified request', async () => {
    const enable = (await createPreviewHandler({ secret: SECRET, token: TOKEN })({
      req: R(`/api/preview?token=${TOKEN}`),
      url: new URL(`http://x/api/preview?token=${TOKEN}`),
      path: '/api/preview',
      headers: new Headers(),
      locals: {},
    })) as Response
    const cookie = enable.headers.getSetCookie()[0]!.split(';')[0]!
    const s = mk()
    expect((await seen(await s(R('/assign', { cookie }))))[1]).toBe('data=published:rewritten')
  })
})

describe('the unmarked probe answers only for the framework’s preview set', () => {
  it('an app set (loggedIn): the member page is marked, never served to the next visitor', async () => {
    const s = mk()
    expect(await seen(await s(R('/member', { 'x-user': 'bob' })))).toEqual(['BYPASS', 'data=member-content'])
    const anon = await seen(await s(R('/member')))
    expect(anon[1]).toBe('data=public-content')
  })
})

describe('the preview probe after merging the visitor link (#5173)', () => {
  const enableCookie = async (): Promise<string> => {
    const enable = (await createPreviewHandler({ secret: SECRET, token: TOKEN })({
      req: R(`/api/preview?token=${TOKEN}`),
      url: new URL(`http://x/api/preview?token=${TOKEN}`),
      path: '/api/preview',
      headers: new Headers(),
      locals: {},
    })) as Response

    return enable.headers.getSetCookie()[0]!.split(';')[0]!
  }

  it('isPreview(ctx) on a data request answers for the visitor’s verified request', async () => {
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const previewRoutes: RouteRecord[] = [
      { path: '/draft', component: Show, serverLoader: async (ctx: LoaderContext) => (isPreview(ctx) ? 'DRAFT' : 'published') },
    ]
    const s = createServer({
      routes: previewRoutes,
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } },
      middleware: [previewMiddleware({ secret: SECRET })],
    })
    const cookie = await enableCookie()
    const data = await s(R('/_pyreon/data?path=%2Fdraft', { cookie }))
    expect(await data.json()).toEqual({ data: { 0: 'DRAFT' } })
    const forged = await s(R('/_pyreon/data?path=%2Fdraft', { cookie: `${cookie}x` }))
    expect(await forged.json()).toEqual({ data: { 0: 'published' } })
  })

  it('a loader that assigns a kept verified preview request: the draft is marked, never stored for the next visitor', async () => {
    let kept: Request | undefined
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const assignRoutes: RouteRecord[] = [
      {
        path: '/assign-preview',
        component: Show,
        loader: async (ctx: LoaderContext) => {
          if (kept) ctx.request = kept
          return isPreview(ctx) ? 'DRAFT' : 'published'
        },
      },
    ]
    const s = createServer({
      routes: assignRoutes,
      config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } },
      middleware: [
        previewMiddleware({ secret: SECRET }),
        (ctx) => {
          if (isPreview(ctx)) kept = ctx.req
        },
      ],
    })
    await (await s(R('/assign-preview', { cookie: await enableCookie() }))).text()
    expect(await seen(await s(R('/assign-preview')))).toEqual(['BYPASS', 'data=DRAFT'])
    const again = await seen(await s(R('/assign-preview')))
    expect(again[0]).not.toBe('HIT')
  })
})
