/**
 * #5132: a loader's `ctx.request` is an accessor. Reading it counts as reading
 * `currentRequest()`, through the marking point the server renderer publishes
 * (`globalThis.__PYREON_CURRENT_REQUEST__`), so a page whose loader reads the
 * visitor's request is per-visitor (ISR neither stores nor serves it). This
 * file stands in for the renderer with a spy and checks:
 *
 *   - every path that hands a loader the request (`preloadRoute`, its
 *     `serverLoader` form, `runServerLoaders`, `prefetchLoaderData`) marks
 *     on a read and returns the same `Request`;
 *   - none of the router's own code reads it on the loader's behalf (the
 *     `queryReadKeys()` keying used to copy the context with a spread, which
 *     reads every getter and would have marked every page);
 *   - the context still looks the same to a loader (`'request' in ctx`,
 *     enumerable, destructurable) and has no `request` without one.
 *
 * The ISR behaviour end to end is in `@pyreon/zero`'s
 * `loader-request-per-visitor.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { queryReadKeys } from '../query-read-keys'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { LoaderContext, RouteRecord, RouterInstance } from '../types'

type Host = { __PYREON_CURRENT_REQUEST__?: unknown }
const host = globalThis as Host
let saved: unknown
let marks = 0

beforeEach(() => {
  saved = host.__PYREON_CURRENT_REQUEST__
  marks = 0
  host.__PYREON_CURRENT_REQUEST__ = () => {
    marks++
    return undefined
  }
})

afterEach(() => {
  host.__PYREON_CURRENT_REQUEST__ = saved
})

const Page = () => null
const request = new Request('http://x/p?q=1', { headers: { authorization: 'Bearer alice' } })

/** What each loader saw. */
const seen: { keys: string[]; has: boolean; same: boolean | null }[] = []

const reads = async (ctx: LoaderContext) => {
  seen.push({ keys: Object.keys(ctx), has: 'request' in ctx, same: ctx.request === undefined ? null : ctx.request === request })
  return ctx.request?.headers.get('authorization') ?? 'none'
}

const destructures = async ({ request: r }: LoaderContext) => r?.url ?? 'none'

const ignores = async (ctx: LoaderContext) => {
  seen.push({ keys: Object.keys(ctx), has: 'request' in ctx, same: null })
  return `${ctx.params.id ?? ''}:${ctx.query.q ?? ''}:${ctx.signal.aborted}`
}

function routesWith(loader: (ctx: LoaderContext) => Promise<unknown>, server = false): RouteRecord[] {
  const leaf = server ? { serverLoader: loader } : { loader }

  return [{ path: '/layout', component: Page, loader: ignores, children: [{ path: ':id', component: Page, ...leaf }] }]
}

const at = (routes: RouteRecord[], url: string, keys = false): RouterInstance =>
  createRouter({ routes, url, ...(keys ? { loaderKeys: queryReadKeys() } : {}) }) as unknown as RouterInstance

afterEach(() => {
  seen.length = 0
})

describe('every path that hands a loader the request marks on a read, and only then', () => {
  const paths = {
    preloadRoute: async (routes: RouteRecord[], keys: boolean) => {
      const r = at(routes, '/layout/7?q=1', keys)
      await preloadRoute(r, '/layout/7?q=1', request)
      return r._loaderData
    },
    'preloadRoute (serverLoader)': async (routes: RouteRecord[], keys: boolean) => {
      const r = at(routes, '/layout/7?q=1', keys)
      await preloadRoute(r, '/layout/7?q=1', request)
      return r._loaderData
    },
    runServerLoaders: async (routes: RouteRecord[], keys: boolean) => {
      const r = at(routes, '/layout/7?q=1', keys)
      const out = await runServerLoaders(r, '/layout/7?q=1', request)
      return new Map(Object.entries(out.kind === 'data' ? out.data : {}))
    },
    prefetchLoaderData: async (routes: RouteRecord[], keys: boolean) => {
      const r = at(routes, '/layout/7?q=1', keys)
      await prefetchLoaderData(r, '/layout/7?q=1', request)
      return r._loaderData
    },
  } as const
  type Path = keyof typeof paths
  const isServer = (p: Path) => p === 'preloadRoute (serverLoader)' || p === 'runServerLoaders'

  for (const keys of [false, true]) {
    const label = keys ? ' (loaderKeys: queryReadKeys())' : ''
    for (const p of Object.keys(paths) as Path[]) {
      it(`${p}${label}: a loader that reads ctx.request marks, and gets the request itself`, async () => {
        const data = [...(await paths[p](routesWith(reads, isServer(p)), keys)).values()]
        expect(data).toContain('Bearer alice')
        expect(marks).toBeGreaterThan(0)
        const leaf = seen.find((s) => s.same !== null)
        expect(leaf).toEqual({ keys: ['params', 'query', 'signal', 'request'], has: true, same: true })
      })

      it(`${p}${label}: destructuring { request } is a read`, async () => {
        const data = [...(await paths[p](routesWith(destructures, isServer(p)), keys)).values()]
        expect(data).toContain('http://x/p?q=1')
        expect(marks).toBeGreaterThan(0)
      })

      it(`${p}${label}: loaders that never read it are not marked by anything the router does`, async () => {
        const data = [...(await paths[p](routesWith(ignores, isServer(p)), keys)).values()]
        expect(data).toContain('7:1:false')
        // The context still says a request is there.
        expect(seen.every((s) => s.has && s.keys.includes('request'))).toBe(true)
        expect(marks).toBe(0)
      })
    }
  }
})

describe('without a request', () => {
  it('the context has no request key, and nothing is marked (an SSG build, a client navigation)', async () => {
    const r = at(routesWith(reads), '/layout/7')
    await preloadRoute(r, '/layout/7')
    expect(seen.map((s) => s.has)).toEqual([false, false])
    expect(seen[0]?.keys).toEqual(['params', 'query', 'signal'])
    expect(marks).toBe(0)
  })

  it('a client navigation hands loaders no request', async () => {
    const r = at(routesWith(reads), '/')
    await r.push('/layout/8')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((s) => !s.has)).toBe(true)
    expect(marks).toBe(0)
  })
})

describe('with no renderer loaded', () => {
  it('reading the request still returns it (nothing to mark)', async () => {
    host.__PYREON_CURRENT_REQUEST__ = undefined
    const r = at(routesWith(reads), '/layout/7')
    await preloadRoute(r, '/layout/7', request)
    expect([...r._loaderData.values()]).toContain('Bearer alice')
  })

  it('a non-function global (a named DOM element) is not called', async () => {
    host.__PYREON_CURRENT_REQUEST__ = { id: '__PYREON_CURRENT_REQUEST__' }
    const r = at(routesWith(reads), '/layout/7')
    await preloadRoute(r, '/layout/7', request)
    expect([...r._loaderData.values()]).toContain('Bearer alice')
  })
})

describe('the preview probe (the one unmarked look, for isPreview)', () => {
  const probeOf = async (): Promise<{ ctx: LoaderContext; probe: unknown }> => {
    let captured: LoaderContext | undefined
    const r = at(
      [{ path: '/p', component: Page, loader: async (ctx: LoaderContext) => void (captured = ctx) }],
      '/p',
    )
    await preloadRoute(r, '/p', request)

    return { ctx: captured!, probe: (captured as unknown as Record<symbol, unknown>)[Symbol.for('pyreon.loaderRequestIn')] }
  }

  it('answers membership in a caller-owned WeakSet without marking, and is not enumerable', async () => {
    const { ctx, probe } = await probeOf()
    expect(typeof probe).toBe('function')
    expect(Object.keys(ctx)).toEqual(['params', 'query', 'signal', 'request'])
    const answer = probe as (set: WeakSet<Request>) => boolean
    expect(answer(new WeakSet([request]))).toBe(true)
    expect(answer(new WeakSet())).toBe(false)
    expect(marks).toBe(0)
  })

  it('never hands the request to a fake set', async () => {
    const { probe } = await probeOf()
    let stolen: unknown
    const fake = { has: (r: unknown) => ((stolen = r), true) } as unknown as WeakSet<Request>
    expect(() => (probe as (set: WeakSet<Request>) => boolean)(fake)).toThrow(TypeError)
    expect(stolen).toBeUndefined()
  })
})
