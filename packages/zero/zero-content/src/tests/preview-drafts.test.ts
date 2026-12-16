// @vitest-environment node
// Node env: happy-dom's Headers hide `set-cookie` (a browser-forbidden
// response header), and the preview cookie is minted server-side.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, type LoaderContext, preloadRoute } from '@pyreon/router'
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
  // per-visitor and turn ISR off for every public visitor).
  it('getCollection(name, ctx) in a loader: drafts for a verified preview, and the request is never read', async () => {
    seed()
    vi.stubEnv('NODE_ENV', 'production')
    const host = globalThis as { __PYREON_CURRENT_REQUEST__?: unknown }
    const saved = host.__PYREON_CURRENT_REQUEST__
    let reads = 0
    host.__PYREON_CURRENT_REQUEST__ = () => {
      reads++
      return undefined
    }
    try {
      const slugsFor = async (request: Request): Promise<string[]> => {
        let slugs: string[] = []
        const routes = [
          {
            path: '/blog',
            component: () => null,
            loader: async (ctx: LoaderContext) => {
              slugs = (await getCollection('docs', ctx)).map((e) => e.slug)
              return null
            },
          },
        ]
        await preloadRoute(createRouter({ routes, url: '/blog' }), '/blog', request)

        return slugs
      }
      expect(await slugsFor(await previewRequest(true))).toEqual(['published', 'wip'])
      expect(await slugsFor(await previewRequest(false))).toEqual(['published'])
      expect(await slugsFor(new Request('https://x.test/blog'))).toEqual(['published'])
      expect(reads).toBe(0)
    } finally {
      host.__PYREON_CURRENT_REQUEST__ = saved
    }
  })
})
