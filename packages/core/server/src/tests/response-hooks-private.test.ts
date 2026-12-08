// @vitest-environment node
/**
 * #5031 review rounds 4-5: the per-visitor downgrade is applied once more to
 * the FINAL response, after response hooks, and covers every shared-cache
 * header. A hook may return a response with immutable headers (a
 * `Response.redirect`): it is copied onto a new response.
 */
import '@pyreon/runtime-server'
import { _openRequestScope } from '@pyreon/runtime-server/internal'
import { describe, expect, it } from 'vitest'
import type { MiddlewareContext } from '../middleware'
import { applyResponseHooks, onResponse } from '../response-hooks'

type Seam = { perVisitor(what: string): void }
const seam = (): Seam => (globalThis as { __PYREON_REQUEST_PHASE__?: Seam }).__PYREON_REQUEST_PHASE__!

async function inRequest(req: Request, perVisitor: boolean, fn: () => Promise<Response>): Promise<Response> {
  const scope = _openRequestScope(req)
  try {
    return await scope.run(async () => {
      if (perVisitor) seam().perVisitor('store "session"')
      return fn()
    })
  } finally {
    scope.release()
  }
}

const ctxFor = (req: Request) => ({ req }) as Pick<MiddlewareContext, 'req'>

describe('applyResponseHooks keeps a per-visitor response private', () => {
  it('a hook that marks the response public and adds CDN headers: private again, CDN headers gone', async () => {
    const req = new Request('http://x/p')
    const res = await inRequest(req, true, async () => {
      onResponse(ctxFor(req), (r) => {
        const headers = new Headers(r.headers)
        headers.set('cache-control', 'public, s-maxage=60')
        headers.set('cdn-cache-control', 'max-age=60')

        return new Response(r.body, { status: r.status, headers })
      })

      return applyResponseHooks(req, new Response('page'))
    })
    expect(res.headers.get('cache-control')).toBe('private')
    expect(res.headers.get('cdn-cache-control')).toBeNull()
    expect(res.headers.get('x-pyreon-per-visitor')).toBe('store "session"')
    expect(await res.text()).toBe('page')
  })

  it('a hook returning immutable headers (a redirect): copied onto a private response', async () => {
    const req = new Request('http://x/r')
    const res = await inRequest(req, true, async () => {
      onResponse(ctxFor(req), () => Response.redirect('http://x/elsewhere', 302))
      return applyResponseHooks(req, new Response('x'))
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('http://x/elsewhere')
    expect(res.headers.get('cache-control')).toBe('private')
  })

  it('an anonymous request: the hook’s headers are kept, the redirect returned as is', async () => {
    const req = new Request('http://x/a')
    const redirect = Response.redirect('http://x/elsewhere', 302)
    const res = await inRequest(req, false, async () => {
      onResponse(ctxFor(req), () => redirect)
      return applyResponseHooks(req, new Response('x'))
    })
    expect(res).toBe(redirect)
  })
})
