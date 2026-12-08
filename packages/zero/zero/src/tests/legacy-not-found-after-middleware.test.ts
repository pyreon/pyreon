/**
 * `createServer({ notFoundComponent })` with no `_404` route (the legacy
 * fallback) answered its 404 page BEFORE any middleware ran: API routes,
 * middleware answers, the framework endpoints and POSTs to unknown paths all
 * got the 404 page, and the page itself got no security headers (#5067
 * review, probeNF). The fallback now runs after the whole chain, only for a
 * GET/HEAD that reaches the page render and matches no route, in the bare
 * composition and under an outer `createISRHandler` alike.
 */
import { h } from '@pyreon/core'
import type { Middleware } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'

const routes = [{ path: '/q', component: () => h('p', null, 'q') }]
const apiRoutes = [{ pattern: '/api/ping', module: { GET: () => new Response('pong') } }]

const mw: Middleware = (ctx) => {
  ctx.headers.set('x-frame-options', 'DENY')
  if (ctx.url.pathname === '/mw-api') return new Response('mw-pong')
}

const make = () => createServer({ routes, apiRoutes, middleware: [mw], notFoundComponent: () => h('p', null, 'NF'), config: { mode: 'ssr', ssr: { mode: 'string' } } })

describe('the legacy notFoundComponent runs after middleware', () => {
  it.each([
    ['bare createServer', () => make()],
    ['createISRHandler(createServer(...))', () => createISRHandler(make(), { revalidate: 60 })],
  ])('%s: API routes, middleware answers and POSTs are not the 404 page; an unknown page is, with the middleware headers', async (_label, build) => {
    const app = build()
    const seen: string[] = []
    for (const [method, path] of [['GET', '/api/ping'], ['GET', '/mw-api'], ['POST', '/mw-api'], ['GET', '/nope'], ['POST', '/nope']] as const) {
      const res = await app(new Request(`http://x${path}`, { method }))
      const text = await res.text()
      seen.push(`${method} ${path} ${res.status} ${text.includes('<p>NF</p>') ? 'NF' : text}`)
    }
    expect(seen).toEqual(['GET /api/ping 200 pong', 'GET /mw-api 200 mw-pong', 'POST /mw-api 200 mw-pong', 'GET /nope 404 NF', 'POST /nope 405 '])
    const nf = await app(new Request('http://x/nope'))
    expect([nf.status, nf.headers.get('x-frame-options')]).toEqual([404, 'DENY'])
  })
})
