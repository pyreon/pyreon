/** The headers of an answer that is for one visitor only, on every kind of `Response` an app can give. */
import { describe, expect, it } from 'vitest'
import '../index'
import { _markPerVisitor, _openHandlerScope, type RequestScopeImpl } from '../request-scope'

/** What `sessionMiddleware` takes when it runs, by the same name (zero's `utils/signed-cookie.ts`). */
const sessionMarker = (): (() => void) =>
  (globalThis as unknown as Record<symbol, RequestScopeImpl>)[Symbol.for('pyreon.request.scopeImpl')]!.sessionMarker()

/** What goes out for `response` when the request did `work` first. */
async function sent(response: Response, work: () => unknown): Promise<Response> {
  const scope = _openHandlerScope(new Request('http://localhost/'))
  await scope.run(work)

  return scope.run(() => scope.finish(response))
}

/** What goes out for `response` when the request read the visitor's session. */
const answer = (response: Response): Promise<Response> => sent(response, () => sessionMarker()())

const caching = (res: Response): (string | null)[] => [res.headers.get('cache-control'), res.headers.get('vary')]
const PRIVATE = ['private, no-store', 'Cookie']

describe('an answer for one visitor', () => {
  it('is private, and varies by cookie', async () => {
    const res = await answer(Response.json({ user: 'ada' }, { status: 201 }))
    expect([res.status, ...caching(res), res.headers.get('content-type'), await res.json()]).toEqual([
      201,
      ...PRIVATE,
      'application/json',
      { user: 'ada' },
    ])
  })

  it('of a request that read no session is the same Response', async () => {
    const own = Response.json({})
    expect(await sent(own, () => sessionMarker())).toBe(own)
  })

  it.each([
    ['Cache-Control', 'public, max-age=60'],
    ['Cache-Control', 'private, max-age=60'],
    ['CDN-Cache-Control', 'max-age=60'],
    ['Cloudflare-CDN-Cache-Control', 'max-age=60'],
    ['Surrogate-Control', 'max-age=60'],
    ['X-Accel-Expires', '60'],
  ])('that says itself how it may be stored stays as it is: %s: %s', async (name, value) => {
    const own = new Response('x', { headers: { [name]: value } })
    expect(await answer(own)).toBe(own)
  })

  it.each([
    ['Accept-Encoding', 'Accept-Encoding, Cookie'],
    ['Accept, cookie', 'Accept, cookie'],
    ['X-Cookie', 'X-Cookie, Cookie'],
    ['*', '*'],
    ['', 'Cookie'],
  ])('keeps its own Vary: %s', async (own, sent) => {
    expect(caching(await answer(new Response('x', { headers: { vary: own } })))).toEqual(['private, no-store', sent])
  })

  it('is a copy: one Response an app gives to everyone stays as it was', async () => {
    const shared = new Response(null, { status: 204 })
    const [first, second] = [await answer(shared), await answer(shared)]
    expect([caching(first), caching(second), caching(shared)]).toEqual([PRIVATE, PRIVATE, [null, null]])
  })

  it('can be a redirect, whose headers cannot be changed', async () => {
    const res = await answer(Response.redirect('http://localhost/login', 302))
    expect([res.status, res.headers.get('location'), ...caching(res)]).toEqual([302, 'http://localhost/login', ...PRIVATE])
  })

  it('keeps every cookie', async () => {
    const own = new Response('x')
    own.headers.append('set-cookie', 'a=1; Path=/')
    own.headers.append('set-cookie', 'b=2; Expires=Wed, 21 Oct 2026 07:28:00 GMT')
    expect((await answer(own)).headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Expires=Wed, 21 Oct 2026 07:28:00 GMT'])
  })

  it('goes out while its body is still being written', async () => {
    let write!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start: (controller) => void (write = controller) })
    const res = await answer(new Response(body))
    expect(caching(res)).toEqual(PRIVATE)
    write.enqueue(new TextEncoder().encode('one '))
    write.enqueue(new TextEncoder().encode('two'))
    write.close()
    expect(await res.text()).toBe('one two')
  })

  it('that switches the protocol, or is a network error, passes through', async () => {
    // A `Response` cannot be made with status 101.
    const switching = Object.defineProperty(new Response(null), 'status', { value: 101 })
    const socket = Object.defineProperty(new Response(null), 'webSocket', { value: {} })
    const failed = Response.error()
    expect([await answer(switching), await answer(socket), await answer(failed)].map((res, i) => res === [switching, socket, failed][i])).toEqual([
      true,
      true,
      true,
    ])
  })
})

describe('a request that used the session', () => {
  it('is marked from any async context', async () => {
    let mark = (): void => {}
    const res = await sent(new Response('x'), async () => {
      mark = sessionMarker()
      // Another request is active: a queue that runs the work of several.
      const other = _openHandlerScope(new Request('http://localhost/other'))
      other.run(mark)
      expect(caching(other.run(() => other.finish(new Response('other'))))).toEqual([null, null])
    })
    expect(caching(res)).toEqual(PRIVATE)
  })

  it('and whose data varies by visitor gets no weaker default', async () => {
    const res = await sent(new Response('x'), () => {
      _markPerVisitor()
      sessionMarker()()
    })
    expect(caching(res)).toEqual(PRIVATE)
  })

  it('outside a request marks nothing, and does not fail', () => {
    expect(sessionMarker()).not.toThrow()
  })
})
