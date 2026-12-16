// @vitest-environment node
// Node env: happy-dom's Headers hide `set-cookie` (a browser-forbidden
// response header), and the preview cookie is minted server-side.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LoaderContext } from '@pyreon/router'
import { _setRegistry, getCollection } from '../runtime'

const entry = (slug: string, frontmatter: Record<string, unknown> = {}) =>
  async () => ({ slug, frontmatter: { title: slug, ...frontmatter }, headings: [], default: () => null })

afterEach(() => {
  _setRegistry({})
  vi.unstubAllEnvs()
})

describe('preview mode includes drafts in production (getCollection({ request }))', () => {
  const SECRET = 's'.repeat(32)
  const seed = () => _setRegistry({
    docs: { loaders: { published: entry('published'), wip: entry('wip', { draft: true }) } } as never,
  })
  async function previewRequest(valid: boolean): Promise<Request> {
    const { createPreviewHandler, previewMiddleware } = await import('@pyreon/zero/preview')
    const enable = await createPreviewHandler({ secret: SECRET, token: 't'.repeat(32) })({
      req: new Request('https://x.test/api/preview?token=' + 't'.repeat(32)),
      url: new URL('https://x.test/api/preview?token=' + 't'.repeat(32)),
      path: '/api/preview', headers: new Headers(), locals: {}, islandLocals: {},
    }) as Response
    const cookie = enable.headers.getSetCookie()[0]!.split(';')[0]!
    const req = new Request('https://x.test/blog', { headers: { cookie: valid ? cookie : `${cookie}x` } })
    await previewMiddleware({ secret: SECRET })({ req, url: new URL(req.url), path: '/blog', headers: new Headers(), locals: {}, islandLocals: {} })

    return req
  }

  it('a VERIFIED preview request sees drafts; a forged one does not', async () => {
    seed()
    vi.stubEnv('NODE_ENV', 'production')
    expect((await getCollection('docs', { request: await previewRequest(true) })).map((e) => e.slug))
      .toEqual(['published', 'wip'])
    expect((await getCollection('docs', { request: await previewRequest(false) })).map((e) => e.slug))
      .toEqual(['published'])
    // An explicit includeDrafts: false still wins over preview.
    expect((await getCollection('docs', { request: await previewRequest(true), includeDrafts: false })).map((e) => e.slug))
      .toEqual(['published'])
    vi.unstubAllEnvs()
  })

  // #5132: the documented loader recipe passes the context itself. Preview is
  // then asked WITHOUT reading `ctx.request` (a read would mark the page
  // per-visitor and turn ISR off for every public visitor): the public page is
  // stored and HITs, the verified preview visitor gets drafts, a forged cookie
  // does not.
  it('getCollection(name, ctx) in a loader: drafts for a verified preview, and the public page stays cached', async () => {
    seed()
    vi.stubEnv('NODE_ENV', 'production')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { createServer } = await import('@pyreon/zero/server')
      const { createPreviewHandler, previewMiddleware } = await import('@pyreon/zero/preview')
      const { h } = await import('@pyreon/core')
      const { useLoaderData } = await import('@pyreon/router')
      const List = () => {
        const data = useLoaderData<string[]>()
        return h('p', null, () => `slugs=${data()?.join(',')}`)
      }
      // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
      const routes = [
        { path: '/blog', component: List, loader: async (ctx: LoaderContext) => (await getCollection('docs', ctx)).map((e) => e.slug) },
      ]
      const server = createServer({
        routes,
        config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } },
        middleware: [previewMiddleware({ secret: SECRET })],
      })
      const enable = (await createPreviewHandler({ secret: SECRET, token: 't'.repeat(32) })({
        req: new Request('https://x.test/api/preview?token=' + 't'.repeat(32)),
        url: new URL('https://x.test/api/preview?token=' + 't'.repeat(32)),
        path: '/api/preview', headers: new Headers(), locals: {}, islandLocals: {},
      })) as Response
      const cookie = enable.headers.getSetCookie()[0]!.split(';')[0]!
      const get = async (headers: Record<string, string> = {}) => {
        const res = await server(new Request('https://x.test/blog', { headers }))
        return [res.headers.get('x-isr-cache'), (await res.text()).match(/slugs=[^<]*/)?.[0]]
      }
      expect(await get()).toEqual(['MISS', 'slugs=published'])
      expect(await get({ cookie })).toEqual(['BYPASS', 'slugs=published,wip'])
      expect(await get({ cookie: `${cookie}x` })).toEqual(['BYPASS', 'slugs=published'])
      expect(await get()).toEqual(['HIT', 'slugs=published'])
    } finally {
      warn.mockRestore()
    }
  })
})
