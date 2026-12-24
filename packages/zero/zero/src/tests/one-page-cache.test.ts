// @vitest-environment node
//
// A server has ONE page cache (#5386). Its purges are on the server, and reach
// every page it keeps, whichever way the app turned the cache on.
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import { createHandler, wrapServer } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { readSecondCache } from '../entry-source'
import type { ISRConfig } from '../types'
import { createISRHandler, createMemoryStore, type PagePurges } from '../isr'

type Server = PagePurges & ((req: Request) => Promise<Response>)

const built = globalThis as { __ZERO_SERVER_CONFIG__?: unknown }

/** The version of the content that a page renders. */
let version = 1
/** What a render waits for. */
let held: Promise<void> | undefined

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- only the pages below are requested
const routes = (meta: Record<string, unknown> = {}): RouteRecord[] => [
  {
    path: '/post',
    component: () => h('p', null, `v${version}`),
    meta,
    loader: async () => {
      await held

      return null
    },
  },
  { path: '/other', component: () => h('p', null, `v${version}`), meta },
]

const tagsForRequest = (req: Request): string[] => (new URL(req.url).pathname === '/post' ? ['posts'] : [])
const isr: ISRConfig = { revalidate: 60, tagsForRequest }
const pass = <S extends Server>(server: S): S => wrapServer(server, (req) => server(req))
const App = () => h(RouterView, null)

/** Every way to a page cache. */
const SETUPS: Record<string, () => Server> = {
  "zero({ mode: 'isr', isr })": () => {
    built.__ZERO_SERVER_CONFIG__ = { mode: 'isr', isr }

    return createServer({ routes: routes() })
  },
  "createServer({ config }), mode: 'isr'": () => createServer({ routes: routes(), config: { mode: 'isr', isr } }),
  "a page's renderMode": () => createServer({ routes: routes({ renderMode: 'isr' }), config: { mode: 'ssr', isr } }),
  "a page's renderMode, streamed app": () =>
    createServer({ routes: routes({ renderMode: 'isr' }), config: { mode: 'ssr', ssr: { mode: 'stream' }, isr } }),
  'routeRules': () => createServer({ routes: routes(), config: { mode: 'ssr', isr, routeRules: { '/**': { renderMode: 'isr' } } } }),
  'wrapServer(createServer)': () => pass(createServer({ routes: routes(), config: { mode: 'isr', isr } })),
  'createISRHandler(createHandler)': () => createISRHandler(createHandler({ App, routes: routes() }), isr),
  'createISRHandler(wrapServer(createHandler))': () => {
    const handler = createHandler({ App, routes: routes() })

    return createISRHandler(wrapServer(handler, (req) => handler(req)), isr)
  },
  'createISRHandler(a function)': () => createISRHandler(async () => {
    const seen = version
    await held

    return new Response(`<p>v${seen}</p>`, { headers: { 'content-type': 'text/html' } })
  }, isr),
}

const PURGES: Record<string, (server: Server) => Promise<unknown>> = {
  revalidateNow: (server) => server.revalidateNow('/post'),
  revalidateTag: (server) => server.revalidateTag('posts'),
  revalidateAll: (server) => server.revalidateAll(),
}

async function get(server: Server, path = '/post'): Promise<string> {
  const res = await server(new Request(`http://x${path}`))

  return `${res.headers.get('x-isr-cache')} ${(await res.text()).match(/v\d/)?.[0]}`
}

let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  version = 1
  held = undefined
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  delete built.__ZERO_SERVER_CONFIG__
  vi.restoreAllMocks()
})

describe.each(Object.keys(SETUPS))('%s', (setup) => {
  const make = SETUPS[setup] as () => Server

  it.each(Object.keys(PURGES))('%s: the next request gets the new page, and the one after it a hit', async (purge) => {
    const server = make()
    expect([await get(server), await get(server)]).toEqual(['MISS v1', 'HIT v1'])
    version = 2
    expect(await get(server)).toBe('HIT v1')
    await PURGES[purge]?.(server)
    expect([await get(server), await get(server)]).toEqual(['MISS v2', 'HIT v2'])
    expect(error).not.toHaveBeenCalled()
  })

  it.each(Object.keys(PURGES))('%s during a render: its page is not kept', async (purge) => {
    const server = make()
    let release = (): void => {}
    held = new Promise((resolve) => (release = resolve))
    const first = get(server)
    // Past the middleware and into the render, which now waits.
    await new Promise((resolve) => setTimeout(resolve, 20))
    await PURGES[purge]?.(server)
    version = 2
    held = undefined
    release()
    await first
    expect(await get(server)).toBe('MISS v2')
  })

  it('says what a purge found', async () => {
    const server = make()
    expect(await server.revalidateNow('/post')).toEqual({ dropped: false })
    await get(server)
    expect(await server.revalidateNow('/post')).toEqual({ dropped: true })
    await get(server)
    await get(server, '/other')
    expect(await server.revalidateTag('posts')).toEqual({ dropped: 1 })
  })
})

it('under a base, the key of a page has the base', async () => {
  const server = createServer({ routes: routes(), config: { mode: 'isr', base: '/app/', isr } })
  await get(server, '/app/post')
  expect(await server.revalidateNow('/post')).toEqual({ dropped: false })
  expect(await server.revalidateNow('/app/post')).toEqual({ dropped: true })
})

describe('a server that keeps no page', () => {
  it.each(['ssr', 'ssg', 'spa'] as const)("mode: '%s' has the purges, and they find nothing", async (mode) => {
    const server = createServer({ routes: routes(), config: { mode } })
    expect(await server.revalidateNow('/post')).toEqual({ dropped: false })
    expect(await server.revalidateTag('posts')).toEqual({ dropped: 0 })
    expect(await server.revalidateAll()).toBeUndefined()
  })
})

describe('the window of a page', () => {
  const windowOf = async (server: Server): Promise<number | undefined> => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      await get(server)
      const start = Date.now()
      for (const seconds of [5, 20, 60, 120]) {
        // Its last moment as a fresh page, and the first one after it.
        vi.setSystemTime(start + seconds * 1000)
        expect(await get(server)).toMatch(/^HIT/)
        vi.setSystemTime(start + seconds * 1000 + 1)
        if ((await get(server)).startsWith('STALE')) return seconds
      }

      return undefined
    } finally {
      vi.useRealTimers()
    }
  }

  it.each<[string, () => Server, number | undefined]>([
    ['of the page', () => createServer({ routes: routes({ revalidate: 5 }), config: { mode: 'isr', isr: { revalidate: 120 } } }), 5],
    ['of the page, in an ssr app', () => createServer({ routes: routes({ revalidate: 5, renderMode: 'isr' }), config: { mode: 'ssr', isr: { revalidate: 120 } } }), 5],
    ['of the page, before its layout', () => createServer({ routes: [{ path: '/', component: App, meta: { revalidate: 120 }, children: routes({ revalidate: 5 }) }], config: { mode: 'isr' } }), 5],
    ['of the nearest layout', () => createServer({ routes: [{ path: '/', component: App, meta: { revalidate: 20 }, children: routes() }], config: { mode: 'isr' } }), 20],
    ['of the entry', () => createServer({ routes: routes(), config: { mode: 'isr', isr: { revalidate: 20 } } }), 20],
    ['of the entry, before the one in zero({ isr })', () => {
      built.__ZERO_SERVER_CONFIG__ = { mode: 'isr', isr: { revalidate: 120 } }

      return createServer({ routes: routes(), config: { isr: { revalidate: 20 } } })
    }, 20],
    ['of zero({ isr })', () => {
      built.__ZERO_SERVER_CONFIG__ = { mode: 'isr', isr: { revalidate: 20 } }

      return createServer({ routes: routes() })
    }, 20],
    ['60 seconds without one', () => createServer({ routes: routes(), config: { mode: 'isr' } }), 60],
    ['60 seconds in an isr block without one', () => createServer({ routes: routes(), config: { mode: 'isr', isr: { tagsForRequest } } }), 60],
    ['none: until a purge', () => createServer({ routes: routes({ revalidate: false }), config: { mode: 'isr' } }), undefined],
  ])('%s', async (_name, make, seconds) => {
    expect(await windowOf(make())).toBe(seconds)
  })

  it('a guarded page is never in the store', async () => {
    const store = createMemoryStore<never>()
    const set = vi.spyOn(store, 'set')
    const guarded = routes({ revalidate: 60 }).map((route) => ({ ...route, beforeEnter: () => true }))
    const server = createServer({ routes: guarded, config: { mode: 'isr', isr: { ...isr, store } } })
    expect([await get(server), await get(server)]).toEqual(['BYPASS v1', 'BYPASS v1'])
    expect(set).not.toHaveBeenCalled()
  })
})

describe('a second cache', () => {
  const server = () => createServer({ routes: routes(), config: { mode: 'isr', isr } })

  it('around createServer is refused at start, with what to write', () => {
    for (const inner of [server(), pass(server()), createServer({ routes: routes(), config: { mode: 'ssr' } })]) {
      expect(() => createISRHandler(inner, { revalidate: 60, tagsForRequest })).toThrow(
        /^\[Pyreon\] createISRHandler is around a server of createServer[^]*config: \{ isr: \{ revalidate: …, tagsForRequest: … \} \},/,
      )
    }
  })

  it('around createISRHandler is refused at start', () => {
    const inner = createISRHandler(createHandler({ App, routes: routes() }), isr)
    for (const handler of [inner, pass(inner)]) {
      expect(() => createISRHandler(handler, isr)).toThrow('[Pyreon] createISRHandler is around another createISRHandler.')
    }
  })

  it.each<[string, (inner: Server) => (req: Request) => Promise<Response>]>([
    ['the same request', (inner) => (req) => inner(req)],
    ['a request of its own', (inner) => (req) => inner(new Request(req.url))],
  ])('behind a function (%s): pages are served and not kept again, it is said once, and every purge says why it cannot work', async (_name, around) => {
    const outer = createISRHandler(around(server()), isr)
    // Without a shared cache of the app, a page of `createServer` says that nobody else may keep it.
    expect([await get(outer), await get(outer), await get(outer, '/other')]).toEqual(['BYPASS v1', 'BYPASS v1', 'BYPASS v1'])
    expect(error.mock.calls.map(([text]) => String(text).split('\n')[0])).toEqual([
      expect.stringMatching(/^\[Pyreon\] createISRHandler is around a function that calls a server with a page cache of its own\./),
    ])
    for (const purge of Object.values(PURGES)) await expect(purge(outer)).rejects.toThrow('Fix: pass the options to createServer({ config: { isr: { … } } })')
  })

  it('that keeps ANOTHER page is not one: a render may fetch from a server with a cache', async () => {
    const inner = server()
    const outer = createISRHandler(async () => new Response(await (await inner(new Request('http://x/other'))).text(), { headers: { 'content-type': 'text/html' } }), isr)
    // Made from the answer to a request of its own, so it is not kept.
    expect(await get(outer)).toBe('BYPASS v1')
    expect(await outer.revalidateNow('/post')).toEqual({ dropped: false })
    expect(error).not.toHaveBeenCalled()
  })

  it('behind a function whose server keeps no page is not one either', async () => {
    const inner = createServer({ routes: routes(), config: { mode: 'ssr' } })
    const outer = createISRHandler((req) => inner(req), {
      ...isr,
      responseFilter: (res) => new Response(res.body, { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=60' } }),
    })
    await get(outer)
    expect(await outer.revalidateNow('/post')).toEqual({ dropped: true })
    expect(error).not.toHaveBeenCalled()
  })
})

describe('the build reads a second cache in the entry', () => {
  const read = (code: string): string | undefined =>
    readSecondCache(
      `import { createISRHandler, createServer } from '@pyreon/zero/server'\nimport { createHandler, wrapServer } from '@pyreon/server'\n${code}`,
      'src/entry-server.ts',
    )

  it.each([
    ['in one expression', 'export default createISRHandler(createServer({ routes }), { revalidate: 60, store })'],
    ['in a const', 'const server = createServer({ routes })\nexport default createISRHandler(server, { revalidate: 60, store })'],
    ['in an exported const', 'export const server = createServer({ routes })\nexport const pages = createISRHandler(server as Handler, { revalidate: 60, store })\nexport default pages'],
    ['in wrapServer', 'const server = createServer({ routes })\nexport default createISRHandler(wrapServer(server, trace), { revalidate: 60, store })'],
  ])('%s', (_name, code) => {
    expect(read(code)).toContain('config: { isr: { revalidate: …, store: … } },')
  })

  it('around another createISRHandler', () => {
    expect(read('const a = createISRHandler(handler, {})\nexport default createISRHandler(a, options)')).toContain('around another createISRHandler')
  })

  it.each([
    ['a createHandler', 'export default createISRHandler(createHandler({ App, routes }), { revalidate: 60 })'],
    ['a function', 'const server = createServer({ routes })\nexport default createISRHandler((req) => server(req), { revalidate: 60 })'],
    ['what the source does not say', "import { server } from './server'\nexport default createISRHandler(server, { revalidate: 60 })"],
    ['a parameter with the name of the server', 'const server = createServer({ routes })\nconst keep = (server) => createISRHandler(server, {})\nexport default server'],
    ['a const that is itself', 'const a = a\nexport default createISRHandler(a, {})'],
    ['one server', 'export default createServer({ routes })'],
  ])('says nothing about %s', (_name, code) => {
    expect(read(code)).toBeUndefined()
  })
})
