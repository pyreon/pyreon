/**
 * A page cache around a function that calls the handler. The function may hand
 * on a copy of the request, so nothing of a stored page may depend on the
 * request being the same object.
 */
import { h, Suspense } from '@pyreon/core'
import { RouterView, useRoute } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { createISRHandler } from '../isr'
import type { ISRConfig } from '../types'

type Handler = (req: Request) => Promise<Response>

const WRAPPERS: Array<[string, (inner: Handler) => Handler]> = [
  ['the same request', (inner) => (req) => inner(req)],
  ['a copy', (inner) => (req) => inner(new Request(req))],
  ['a copy with other headers', (inner) => (req) => inner(new Request(req.url, { headers: { ...Object.fromEntries(req.headers), 'x-id': '1' } }))],
]

const Page = () => {
  const route = useRoute()

  return h('p', null, () => `[${JSON.stringify(route().query)}]`)
}

/** Reads the visitor's request after the first bytes of a stream went out. */
const Late = async () => {
  await new Promise((resolve) => setTimeout(resolve, 5))

  return h('b', null, `hello ${currentRequest()?.headers.get('cookie')}`)
}

const routes = [
  { path: '/plain', component: Page },
  { path: '/late', component: () => h('div', null, h(Suspense, { fallback: h('i', null, 'wait') }, h(Late, null))) },
  { path: '*', component: () => h('p', null, 'not found') },
]

const App = () => h(RouterView, null)

const byPath = (req: Request) => new URL(req.url).pathname

/** A request as the runtime hands it over: in Deno and on Workers its headers cannot be set. */
let hasFixedHeaders = false

const incoming = (url: string, headers: Record<string, string>): Request => {
  const req = new Request(url, { headers })
  if (hasFixedHeaders) {
    req.headers.set = () => {
      throw new TypeError("Can't modify immutable headers.")
    }
  }

  return req
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

afterEach(() => {
  hasFixedHeaders = false
  vi.restoreAllMocks()
})

describe.each(WRAPPERS)('a cache around a function that hands on %s', (_, wrap) => {
  const serve = (mode: 'string' | 'stream', config: Partial<ISRConfig> = {}, around: (inner: Handler) => Handler = (inner) => inner) => {
    const server = createISRHandler(around(wrap(createHandler({ App, routes, mode }))), { revalidate: 60, ...config })

    return async (path: string, headers: Record<string, string> = {}) => {
      const res = await server(incoming(`http://x${path}`, headers))
      const body = new Uint8Array(await res.arrayBuffer())

      return { cache: res.headers.get('x-isr-cache'), encoding: res.headers.get('content-encoding'), body, html: new TextDecoder().decode(body).replaceAll('&quot;', '"') }
    }
  }

  describe.each(['string', 'stream'] as const)('%s', (mode) => {
    it.each<[string, ISRConfig['cacheKey']]>([
      ["'path-only'", 'path-only'],
      ['a key of the app', byPath],
    ])('a page shows and states the query of its key only: %s', async (_name, cacheKey) => {
      for (const fixed of [false, true]) {
        hasFixedHeaders = fixed
        const get = serve(mode, { cacheKey })

        for (const [path, cache] of [['/plain?page=666', 'MISS'], ['/plain', 'HIT']] as const) {
          const page = await get(path)
          expect(page.cache).toBe(cache)
          expect(page.html).toContain('[{}]')
          expect(page.html).toContain('<meta name="pyreon-query" content="">')
        }
      }
    })

    it.each<[string, Partial<ISRConfig>]>([
      ['', {}],
      [' that the app makes the request of', { revalidateRequest: (req) => new Request(req.url) }],
    ])('so does the page of a render in the background%s', async (_name, config) => {
      let now = 1000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const get = serve(mode, { cacheKey: 'path-only', revalidate: 1, ...config })
      const states = async (path: string, cache: string) => {
        const page = await get(path)
        expect(page.cache).toBe(cache)
        expect(page.html).toContain('[{}]')
        expect(page.html).toContain('<meta name="pyreon-query" content="">')
      }

      await states('/plain?ref=ann', 'MISS')
      now += 5000
      await states('/plain?ref=ben', 'STALE')
      await vi.waitFor(() => states('/plain', 'HIT'))
    })

    it('never stores a page that read the visitor, however late', async () => {
      const get = serve(mode, { cacheKey: byPath })

      for (const name of ['ann', 'ben']) {
        const page = await get('/late', { cookie: name })
        expect(page.cache).toBe('BYPASS')
        expect(page.html).toContain(`hello ${name}`)
      }
    })
  })

  describe('and compresses', () => {
    const gzip = { 'accept-encoding': 'gzip' }
    const text = (body: Uint8Array<ArrayBuffer>) => new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    const compresses = (inner: Handler): Handler => async (req) => {
      const res = await inner(req)
      if (req.headers.get('accept-encoding') !== 'gzip') return res

      return new Response(res.body!.pipeThrough(new CompressionStream('gzip')), { headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' } })
    }

    it('stores the page as text, also from a render in the background', async () => {
      let now = 1000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const get = serve('string', { revalidate: 1 }, compresses)

      for (const cache of ['MISS', 'HIT', 'STALE']) {
        if (cache === 'STALE') now += 5000
        const page = await get('/plain', gzip)
        expect([page.cache, page.encoding]).toEqual([cache, null])
        expect(page.html).toContain('</html>')
      }
      await vi.waitFor(async () => expect((await get('/plain', gzip)).cache).toBe('HIT'))
    })

    it('gives a visitor whose page is not shared what they asked for', async () => {
      const page = await serve('string', {}, compresses)('/plain', { ...gzip, cookie: 'a=1' })
      expect([page.cache, page.encoding]).toEqual(['BYPASS', 'gzip'])
      expect(await text(page.body)).toContain('</html>')
    })

    it('hands on a page that it compresses without being asked, stores none, and says so once', async () => {
      const get = serve('string', {}, (inner) => async (req) => new Response((await inner(req)).body, { headers: { 'content-type': 'text/html', 'content-encoding': 'x-own' } }))

      for (let i = 0; i < 2; i++) {
        const page = await get('/plain')
        expect([page.cache, page.encoding]).toEqual(['BYPASS', 'x-own'])
        expect(page.html).toContain('</html>')
      }
      expect(vi.mocked(console.warn).mock.calls.filter(([line]) => String(line).includes('returns compressed pages'))).toHaveLength(1)
    })
  })
})
