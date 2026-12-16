/**
 * A server loader's `ctx.request` (#5132): the accessor this renderer installs
 * through `globalThis.__PYREON_LOADER_REQUEST__` for `@pyreon/router`.
 *
 * Reading it marks the request whose data it returns (the frame the context
 * was built in), wherever the read happens: in another request's frame (a
 * batcher's flush timer that request set) or in none (a worker started at
 * module load). It also marks the reading frame, as `currentRequest()` does.
 * Assignment replaces the value and reading it back still marks. The preview
 * probe answers unmarked only for zero's own preview set.
 */
import { describe, expect, test } from 'vitest'
import { runWithRequestContext } from '../index'
import { _loadOutsideRequest, _openHandlerScope } from '../internal'

type Attach = (ctx: object, request: Request) => void
const attach = (): Attach => (globalThis as { __PYREON_LOADER_REQUEST__?: Attach }).__PYREON_LOADER_REQUEST__!
const PROBE = Symbol.for('pyreon.loaderRequestIn')
const PREVIEW_SET = Symbol.for('pyreon.zero.previewRequests')

type Ctx = { request?: Request; [PROBE]?: (set: WeakSet<Request>) => boolean }

/**
 * A request's handler scope, with a context built the way the router builds a
 * loader's: inside a render frame of that request.
 */
async function visitor(name: string): Promise<{ req: Request; scope: ReturnType<typeof _openHandlerScope>; ctx: Ctx }> {
  const req = new Request(`http://x/${name}`, { headers: { 'x-user': name } })
  const scope = _openHandlerScope(req)
  const ctx: Ctx = {}
  await scope.run(() => runWithRequestContext(async () => attach()(ctx, req)))

  return { req, scope, ctx }
}

describe('ctx.request marks the request the data belongs to', () => {
  test('read in its own render frame: that request is marked', async () => {
    const bob = await visitor('bob')
    expect(bob.scope.perVisitor).toBe(false)
    await bob.scope.run(() => runWithRequestContext(async () => bob.ctx.request))
    expect(bob.scope.perVisitor).toBe(true)
    bob.scope.release()
  })

  test("read in ANOTHER request's frame (a flush timer that request set): both are marked", async () => {
    const bob = await visitor('bob')
    const anon = await visitor('anon')
    const read = await anon.scope.run(() => runWithRequestContext(async () => bob.ctx.request))
    expect(read).toBe(bob.req)
    // The owner: Bob's page holds Bob's data.
    expect(bob.scope.perVisitor).toBe(true)
    // The reader: a context captured by one request and read in another.
    expect(anon.scope.perVisitor).toBe(true)
    bob.scope.release()
    anon.scope.release()
  })

  test('read OUTSIDE any request (a worker started at module load): the owner is marked', async () => {
    const bob = await visitor('bob')
    const read = await _loadOutsideRequest(async () => bob.ctx.request?.headers.get('x-user'))
    expect(read).toBe('bob')
    expect(bob.scope.perVisitor).toBe(true)
    bob.scope.release()
  })

  test('a read after the response was decided still reaches the mark ISR checks late (markedNow)', async () => {
    const bob = await visitor('bob')
    const perVisitorAtDecision = bob.scope.perVisitor
    await _loadOutsideRequest(async () => bob.ctx.request)
    expect([perVisitorAtDecision, bob.scope.perVisitor]).toEqual([false, true])
    bob.scope.release()
  })

  test('a context that is never read marks nothing', async () => {
    const bob = await visitor('bob')
    expect(Object.keys(bob.ctx)).toEqual(['request'])
    expect(bob.scope.perVisitor).toBe(false)
    bob.scope.release()
  })

  test('built outside any request: a read marks only the reader', async () => {
    const ctx: Ctx = {}
    const req = new Request('http://x/')
    attach()(ctx, req)
    const reader = _openHandlerScope(new Request('http://x/reader'))
    await reader.run(() => runWithRequestContext(async () => ctx.request))
    expect(reader.perVisitor).toBe(true)
    reader.release()
  })
})

describe('assigning ctx.request', () => {
  test('replaces the value for later reads, which still mark', async () => {
    const bob = await visitor('bob')
    const rewritten = new Request('http://x/rewritten', { headers: bob.req.headers })
    bob.ctx.request = rewritten
    expect(bob.scope.perVisitor).toBe(false)
    expect(await _loadOutsideRequest(async () => bob.ctx.request)).toBe(rewritten)
    expect(bob.scope.perVisitor).toBe(true)
    bob.scope.release()
  })

  test('the probe then answers for the assigned request, not the original', async () => {
    const bob = await visitor('bob')
    const own = new WeakSet([bob.req])
    expect(bob.ctx[PROBE]!(own)).toBe(true)
    bob.ctx.request = new Request('http://x/unverified')
    expect(bob.ctx[PROBE]!(own)).toBe(false)
    bob.scope.release()
  })
})

describe('the preview probe', () => {
  const previewSet = (): WeakSet<Request> => {
    const g = globalThis as unknown as Record<symbol, WeakSet<Request> | undefined>

    return (g[PREVIEW_SET] ??= new WeakSet<Request>())
  }

  test("answers for zero's preview set without marking, and is not enumerable", async () => {
    const bob = await visitor('bob')
    expect(bob.ctx[PROBE]!(previewSet())).toBe(false)
    previewSet().add(bob.req)
    expect(bob.ctx[PROBE]!(previewSet())).toBe(true)
    expect(Object.keys(bob.ctx)).toEqual(['request'])
    expect(bob.scope.perVisitor).toBe(false)
    bob.scope.release()
  })

  test('follows zero’s visitor link for the preview set (a data request’s page request), unmarked', async () => {
    const g = globalThis as unknown as Record<symbol, WeakMap<Request, Request> | undefined>
    const links = (g[Symbol.for('pyreon.zero.visitorRequest')] ??= new WeakMap<Request, Request>())
    const bob = await visitor('bob')
    const verified = new Request('http://x/visitor')
    previewSet().add(verified)
    links.set(bob.req, verified)
    expect(bob.ctx[PROBE]!(previewSet())).toBe(true)
    expect(bob.scope.perVisitor).toBe(false)
    // Another set never follows the link.
    expect(bob.ctx[PROBE]!(new WeakSet([verified]))).toBe(false)
    bob.scope.release()
  })

  test('after an assignment the probe marks first and asks about the assigned request itself', async () => {
    const g = globalThis as unknown as Record<symbol, WeakMap<Request, Request> | undefined>
    const links = (g[Symbol.for('pyreon.zero.visitorRequest')] ??= new WeakMap<Request, Request>())
    const bob = await visitor('bob')
    // Another visitor's verified preview request, kept by app code.
    const kept = new Request('http://x/editor')
    previewSet().add(kept)
    bob.ctx.request = kept
    expect(bob.ctx[PROBE]!(previewSet())).toBe(true)
    expect(bob.scope.perVisitor).toBe(true)
    // An assigned request is not resolved through the link.
    const derived = new Request('http://x/derived')
    links.set(derived, kept)
    const other = await visitor('carol')
    other.ctx.request = derived
    expect(other.ctx[PROBE]!(previewSet())).toBe(false)
    bob.scope.release()
    other.scope.release()
  })

  test('any other set (an app `loggedIn` set) marks the request, like a read', async () => {
    const bob = await visitor('bob')
    const loggedIn = new WeakSet([bob.req])
    expect(bob.ctx[PROBE]!(loggedIn)).toBe(true)
    expect(bob.scope.perVisitor).toBe(true)
    bob.scope.release()
  })

  test('never hands the request to a fake set', async () => {
    const bob = await visitor('bob')
    let stolen: unknown
    const fake = { has: (r: unknown) => ((stolen = r), true) } as unknown as WeakSet<Request>
    expect(() => bob.ctx[PROBE]!(fake)).toThrow(TypeError)
    expect(stolen).toBeUndefined()
    bob.scope.release()
  })

  test('uses the WeakSet.prototype.has captured at load, not the current one', async () => {
    const bob = await visitor('bob')
    const original = WeakSet.prototype.has
    let called = false
    WeakSet.prototype.has = function (this: WeakSet<object>, v: object) {
      called = true
      return original.call(this, v)
    }
    try {
      bob.ctx[PROBE]!(new WeakSet())
    } finally {
      WeakSet.prototype.has = original
    }
    expect(called).toBe(false)
    bob.scope.release()
  })
})
