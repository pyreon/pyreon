/** The endpoint of the route OG images with the real sharp: which cards it draws, and what it says when it has too much to do. */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { MiddlewareContext } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { inTurn } from '../draw-svg'
import { createOgImageMiddleware, rasterizeOgSvg, renderRouteOgSvg } from '../og-route'

const card = ({ params, data }: { params: { id: string }; data: string }) =>
  h('svg', { width: 10, height: 10 }, h('title', { id: params.id }, params.id), h('text', null, data))

const routes: RouteRecord[] = [
  { path: '/posts/:id', component: () => null, loader: async () => 'a\u0001 & b\uD800 \u{1F600} ]]>', og: async () => card } as unknown as RouteRecord,
]

const middleware = createOgImageMiddleware(routes, { width: 10, height: 10 })

const ask = async (id: string): Promise<Response> => {
  const url = `http://a.test/_zero/og/posts/${id}.png`

  return (await middleware({ req: new Request(url), url: new URL(url), locals: {}, headers: new Headers() } as unknown as MiddlewareContext)) as Response
}

describe('the card of a route', () => {
  it('may hold any character', async () => {
    expect(await renderRouteOgSvg(routes, '/posts/a%0Bb')).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title id="ab">ab</title><text>a &amp; b \u{1F600} ]]&gt;</text></svg>',
    )
    for (const id of ['a', 'a%0Bb', '%00', '%EF%BF%BF', '%3Csvg%3E']) {
      const res = await ask(id)
      expect([id, res.status]).toEqual([id, 200])
      expect([...new Uint8Array(await res.arrayBuffer()).subarray(1, 4)]).toEqual([...Buffer.from('PNG')])
    }
  })

  it('is cut when a text is very long', async () => {
    expect((await renderRouteOgSvg(routes, `/posts/${'a'.repeat(9000)}`))!.match(/a{9,}/g)!.map((text) => text.length)).toEqual([9000, 500])
    expect((await ask('a'.repeat(9000))).status).toBe(200)
  })

  it('that is no SVG is refused, and the next one is drawn', async () => {
    const broken = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><x:y/></svg>'
    const results = await Promise.allSettled(Array.from({ length: 1000 }, () => rasterizeOgSvg(broken, 10, 10)))
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1000)
    expect((await rasterizeOgSvg(broken.replace('<x:y/>', ''), 10, 10)).subarray(1, 4).toString()).toBe('PNG')
  })

  it('waits for the cards before it; a request too many is told to come back', async () => {
    let done: () => void = () => {}
    const other = inTurn(() => new Promise<void>((resolve) => (done = resolve)))
    const answers = Array.from({ length: 101 }, () => ask('a'))
    const refused = await Promise.race(answers)
    expect([refused.status, refused.headers.get('Retry-After'), refused.headers.get('Cache-Control')]).toEqual([503, '5', 'no-store'])
    done()
    await other
    const statuses = (await Promise.all(answers)).map((res) => res.status)
    expect(statuses.filter((status) => status === 200)).toHaveLength(100)
  })
})
