/**
 * The link from a Request the framework builds for a visitor to the
 * visitor's own request (#5173), and the per-visitor lookups that follow it.
 */
import type { MiddlewareContext } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createPreviewHandler, isPreview, previewMiddleware } from '../preview'
import { getSession, sessionMiddleware } from '../session'
import { _linkVisitorRequest, visitorRequest } from '../visitor-request'

const ctxFor = (req: Request): MiddlewareContext => ({
  req,
  url: new URL(req.url),
  path: new URL(req.url).pathname,
  headers: new Headers(),
  locals: {},
})

describe('visitorRequest', () => {
  it('an unlinked request is its own visitor request', () => {
    const req = new Request('https://x.test/')
    expect(visitorRequest(req)).toBe(req)
  })

  it('a chain of derived requests resolves to the first', () => {
    const visitor = new Request('https://x.test/a')
    const page = new Request('https://x.test/b')
    const again = new Request('https://x.test/c')
    _linkVisitorRequest(page, visitor)
    _linkVisitorRequest(again, page)
    expect(visitorRequest(again)).toBe(visitor)
    expect(visitorRequest(page)).toBe(visitor)
  })

  it('a link is set once: it cannot be re-pointed at another visitor', () => {
    const alice = new Request('https://x.test/', { headers: { cookie: 'who=alice' } })
    const bob = new Request('https://x.test/', { headers: { cookie: 'who=bob' } })
    const page = new Request('https://x.test/page')
    _linkVisitorRequest(page, alice)
    _linkVisitorRequest(page, bob)
    expect(visitorRequest(page)).toBe(alice)
  })

  it('a request is never linked to itself', () => {
    const req = new Request('https://x.test/')
    _linkVisitorRequest(req, req)
    expect(visitorRequest(req)).toBe(req)
  })
})

describe('the per-visitor lookups follow the link, in every source shape', () => {
  const SECRET = 's'.repeat(32)

  it('getSession(Request) and getSession({ request })', async () => {
    const visitor = new Request('https://x.test/')
    const ctx = ctxFor(visitor)
    await sessionMiddleware({ secret: SECRET })(ctx)
    const derived = new Request('https://x.test/page')
    expect(() => getSession(derived)).toThrow('[Pyreon] getSession: no session')
    _linkVisitorRequest(derived, visitor)
    expect(getSession(derived)).toBe(getSession(ctx))
    expect(getSession({ request: derived })).toBe(getSession(ctx))
  })

  it('isPreview(Request) and isPreview({ request }); an unlinked request of the same visitor is not in preview', async () => {
    const token = 't'.repeat(32)
    const enable = (await createPreviewHandler({ secret: SECRET, token })(
      ctxFor(new Request(`https://x.test/api/preview?token=${token}`)),
    )) as Response
    const cookie = enable.headers.getSetCookie()[0]!.split(';')[0]!
    const visitor = new Request('https://x.test/', { headers: { cookie } })
    await previewMiddleware({ secret: SECRET })(ctxFor(visitor))
    // Same cookie, never verified by the middleware: no drafts.
    const copy = new Request('https://x.test/page', { headers: { cookie } })
    expect(isPreview(copy)).toBe(false)
    _linkVisitorRequest(copy, visitor)
    expect(isPreview(copy)).toBe(true)
    expect(isPreview({ request: copy })).toBe(true)
  })
})
