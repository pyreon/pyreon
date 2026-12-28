// @vitest-environment node
/**
 * #5114 round 5: the `/_pyreon/data` endpoint answers a guard's `notFound()`
 * with the data of the not-found page above the denier, as the page render
 * does, in one run: each guard and middleware once, and the page's server
 * loader sees the request's state as it stands at the denial (the root's
 * `beforeEnter` wrote, then the denier). The denied route's loader never runs.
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

describe("the data endpoint: a guard's not-found page is one run", () => {
  it("each step once; the page's server loader sees the state at the denial; the denied route's loader never runs", async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: C,
        notFoundComponent: C,
        middleware: () => void runs.push('root.mw'),
        beforeEnter: () => (runs.push('root.enter'), stores()?.set('layout', { state: { who: 'alice' } }), true),
        serverLoader: async () => (
          runs.push('root.loader'),
          { layout: stores()?.has('layout') ?? false, denier: stores()?.has('secret') ?? false }
        ),
        hasServerLoader: true,
        children: [
          {
            path: 'secret',
            component: C,
            serverLoader: async () => (runs.push('secret.loader'), 'SECRET-DATA'),
            hasServerLoader: true,
            beforeEnter: () => {
              runs.push('denier')
              stores()?.set('secret', { state: { value: 'DENIER-WROTE' } })
              return notFound()
            },
          },
        ],
      } as RouteRecord,
    ]
    const res = (await createDataEndpointMiddleware(routes)(ctxFor('http://x/_pyreon/data?path=%2Fsecret'))) as Response
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not found', at: '/', data: { 0: { layout: true, denier: true } } })
    expect(runs).toEqual(['root.mw', 'root.enter', 'denier', 'root.loader'])
  })

  it("a refused route whose middleware ran: the bare 404; the page's server loader never sees what it loaded", async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: C,
        notFoundComponent: C,
        serverLoader: async () => (runs.push('root.loader'), stores()?.get('doc')),
        hasServerLoader: true,
        children: [
          {
            path: 'admin',
            component: C,
            beforeEnter: () => (runs.push('denier'), notFound()),
            children: [
              {
                path: 'users',
                component: C,
                middleware: () => (runs.push('users.mw'), void stores()?.set('doc', 'TOP-SECRET-DOC')),
              },
            ],
          },
        ],
      } as RouteRecord,
    ]
    const res = (await createDataEndpointMiddleware(routes)(ctxFor('http://x/_pyreon/data?path=%2Fadmin%2Fusers'))) as Response
    const body = await res.text()
    expect(res.status).toBe(404)
    expect(body).not.toContain('TOP-SECRET-DOC')
    expect(JSON.parse(body)).toEqual({ error: 'not found' })
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(runs).toEqual(['users.mw', 'denier'])
  })

  it('beforeEnter [check, load, check], the second check refuses: the bare 404, no loader runs', async () => {
    const runs: string[] = []
    const check = () => (runs.push('check'), stores()?.has('doc') ? notFound() : true)
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: C,
        notFoundComponent: C,
        serverLoader: async () => (runs.push('root.loader'), stores()?.get('doc')),
        hasServerLoader: true,
        children: [
          { path: 'doc', component: C, beforeEnter: [check, () => (runs.push('load'), stores()?.set('doc', 'TOP-SECRET-DOC'), true), check] },
        ],
      } as RouteRecord,
    ]
    const res = (await createDataEndpointMiddleware(routes)(ctxFor('http://x/_pyreon/data?path=%2Fdoc'))) as Response
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not found' })
    expect(runs).toEqual(['check', 'load', 'check'])
  })
})
