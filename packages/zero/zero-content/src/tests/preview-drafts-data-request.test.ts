// @vitest-environment node
// Node env: happy-dom's Headers hide `set-cookie`, and the preview cookie is
// minted server-side.
//
// #5173: a verified preview visitor sees drafts on a client navigation too.
// The data endpoint hands the server loader a Request built for the page URL;
// `getCollection(name, { request })` must still recognise the preview the
// middleware verified on the visitor's request, and a forged cookie must
// still give no drafts.
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _setRegistry, getCollection } from '../runtime'

const SECRET = 's'.repeat(32)
const TOKEN = 't'.repeat(32)
const ORIGIN = 'https://x.test'

const entry = (slug: string, frontmatter: Record<string, unknown> = {}) =>
  async () => ({ slug, frontmatter: { title: slug, ...frontmatter }, headings: [], default: () => null })

afterEach(() => {
  _setRegistry({})
  vi.unstubAllEnvs()
})

async function previewCookie(): Promise<string> {
  const { createPreviewHandler } = await import('@pyreon/zero/preview')
  const url = `${ORIGIN}/api/preview?token=${TOKEN}`
  const enable = (await createPreviewHandler({ secret: SECRET, token: TOKEN })({
    req: new Request(url),
    url: new URL(url),
    path: '/api/preview',
    headers: new Headers(),
    locals: {},
    islandLocals: {},
  })) as Response

  return enable.headers.getSetCookie()[0]!.split(';')[0]!
}

describe('preview drafts on the data endpoint (#5173)', () => {
  it.each([
    ['a verified preview cookie', true, ['published', 'wip']],
    ['a forged preview cookie', false, ['published']],
  ] as const)('%s: the page load and the data request list the same entries', async (_label, valid, expected) => {
    vi.stubEnv('NODE_ENV', 'production')
    _setRegistry({
      docs: { loaders: { published: entry('published'), wip: entry('wip', { draft: true }) } } as never,
    })
    const { createServer } = await import('@pyreon/zero/server')
    const { previewMiddleware } = await import('@pyreon/zero/preview')
    const seen: string[][] = []
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const routes: RouteRecord[] = [
      {
        path: '/blog',
        component: () => h('p', null, 'blog'),
        serverLoader: async (ctx: LoaderContext) => {
          const slugs = (await getCollection('docs', ctx)).map((e) => e.slug)
          seen.push(slugs)

          return { slugs }
        },
      },
    ]
    const handler = createServer({
      routes,
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      middleware: [previewMiddleware({ secret: SECRET })],
    })
    const cookie = valid ? await previewCookie() : `${(await previewCookie()).slice(0, -2)}xx`
    const page = await handler(new Request(`${ORIGIN}/blog`, { headers: { cookie } }))
    expect(page.status).toBe(200)
    const data = await handler(new Request(`${ORIGIN}/_pyreon/data?path=%2Fblog`, { headers: { cookie } }))
    expect(data.status).toBe(200)
    expect(await data.json()).toEqual({ data: { 0: { slugs: expected } } })
    expect(seen).toEqual([expected, expected])
  })
})
