/**
 * The page cache decision touches HTML pages only, and never re-wraps a body
 * (#5083 review). A middleware may answer a page path with a stream or a
 * non-HTML file: an event stream, NDJSON held with `holdUntilBodyEnds`, a
 * feed, JSON. Building a copy of such a response released the held original
 * ("Body already used") and labelled a feed `private, no-cache`.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { holdUntilBodyEnds } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- one page under test; unmatched URLs are not
const routes: RouteRecord[] = [{ path: '/', component: () => h('p', null, 'home') }]

function slowStream(): ReadableStream<Uint8Array> {
  let i = 0

  return new ReadableStream({
    async pull(c) {
      await new Promise((r) => setTimeout(r, 2))
      if (i++ < 3) c.enqueue(new TextEncoder().encode(`chunk${i}\n`))
      else c.close()
    },
  })
}

const answer: Middleware = (ctx) => {
  const p = new URL(ctx.req.url).pathname
  if (p === '/sse') return new Response(slowStream(), { headers: { 'content-type': 'text/event-stream' } })
  if (p === '/ndjson') return holdUntilBodyEnds(new Response(slowStream(), { headers: { 'content-type': 'application/x-ndjson' } }), ctx.req)
  if (p === '/feed.xml') return new Response('<rss/>', { headers: { 'content-type': 'application/rss+xml' } })
  if (p === '/data') return Response.json({ ok: true })
  if (p === '/html-stream-immutable') {
    // Headers made immutable (as a proxied `fetch` response has): the label
    // is set on a copy, which must carry the held body intact.
    const held = holdUntilBodyEnds(new Response(slowStream(), { headers: { 'content-type': 'text/html; charset=utf-8' } }), ctx.req)
    const immutable = new Headers(held.headers)
    Object.defineProperty(immutable, 'set', { value: () => { throw new TypeError('immutable') } })
    Object.defineProperty(held, 'headers', { value: immutable, configurable: true })

    return held
  }
  if (p === '/html-stream') return holdUntilBodyEnds(new Response(slowStream(), { headers: { 'content-type': 'text/html; charset=utf-8' } }), ctx.req)

  return undefined
}

const STREAMED = 'chunk1\nchunk2\nchunk3\n'

describe.each(['ssr', 'isr'] as const)('mode %s: middleware answers on page paths', (mode) => {
  const server = () => createServer({ routes, middleware: [answer], config: { mode, ssr: { mode: 'string' } } })

  it.each([
    ['/sse', STREAMED],
    ['/ndjson', STREAMED],
    ['/feed.xml', '<rss/>'],
    ['/data', '{"ok":true}'],
  ])('%s keeps its body and its own (absent) Cache-Control', async (path, body) => {
    const res = await server()(new Request(`http://localhost${path}`))
    expect([await res.text(), res.headers.get('cache-control')]).toEqual([body, null])
  })

  it('a held HTML stream is labelled IN PLACE: its body is never re-wrapped', async () => {
    const res = await server()(new Request('http://localhost/html-stream'))
    expect([await res.text(), res.headers.get('cache-control')]).toEqual([STREAMED, 'private, no-cache'])
  })

  it('a held HTML stream with IMMUTABLE headers is labelled on a copy that carries the body (review 3 nit c)', async () => {
    const res = await server()(new Request('http://localhost/html-stream-immutable'))
    expect([await res.text(), res.headers.get('cache-control')]).toEqual([STREAMED, 'private, no-cache'])
  })

  it('an HTML page is still labelled', async () => {
    const res = await server()(new Request('http://localhost/'))
    await res.text()
    expect(res.headers.get('cache-control')).toBe('private, no-cache')
  })
})
