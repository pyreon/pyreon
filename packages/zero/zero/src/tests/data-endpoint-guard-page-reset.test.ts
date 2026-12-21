// @vitest-environment node
/**
 * #5114 round 4: the `/_pyreon/data` endpoint answers a guard's `notFound()`
 * with the data of the not-found page above the denier, as the page render
 * does: the request's stores start over at the denial (`guardNotFoundPages()`'s
 * default `onDenial`), then the page's whole chain runs again, so a server
 * loader of the page never sees what the denying guard wrote, and does see
 * what the page's own chain (the root's `beforeEnter`) wrote.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { notFound, type RouteRecord } from '@pyreon/router'
import type { MiddlewareContext } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createDataEndpointMiddleware } from '../data-endpoint-middleware'

const C: ComponentFn = () => h('div', null, 'x')

/** The active request's store registry (as `@pyreon/store` reaches it). */
const stores = (): Map<string, unknown> | undefined =>
  (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined }).__PYREON_REQUEST_REGISTRY__?.('store')

function ctxFor(url: string): MiddlewareContext {
  const req = new Request(url)
  const u = new URL(url)
  return { req, url: u, path: u.pathname + u.search, headers: new Headers(), locals: {} }
}

describe("the data endpoint: a guard's not-found page starts the request's stores over", () => {
  it("the page's server loader sees its own chain's writes, never the denying guard's", async () => {
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: C,
        notFoundComponent: C,
        beforeEnter: () => (stores()?.set('layout', { state: { who: 'alice' } }), true),
        serverLoader: async () => ({ layout: stores()?.has('layout') ?? false, leaked: stores()?.has('secret') ?? false }),
        hasServerLoader: true,
        children: [
          {
            path: 'secret',
            component: C,
            beforeEnter: () => {
              stores()?.set('secret', { state: { value: 'PROJECT-SECRET' } })
              return notFound()
            },
          },
        ],
      } as RouteRecord,
    ]
    const res = (await createDataEndpointMiddleware(routes)(ctxFor('http://x/_pyreon/data?path=%2Fsecret'))) as Response
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not found', at: '/', data: { 0: { layout: true, leaked: false } } })
  })
})
