// @vitest-environment node
/**
 * The server entries' request scope (#5012, `request-scope.ts`): one scope per
 * server request, opened before any user code runs, joined by every step of
 * the same request and by a linked sub-request, and NEVER joined by an entry
 * for another request (an ISR background revalidation inside a request).
 */
import { createContext, h, provide, useContext } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { describe, expect, it, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { REGISTRY_SEAMS } from '../registry-seams'
import {
  _beginRender,
  _holdResponseBody,
  _inRequestScope,
  _linkSubrequest,
  _openRequestScope,
  _perVisitorHeaderValue,
  _privateIfPerVisitor,
  _releaseResponseBody,
  _requestPerVisitor,
  _sharedCacheControl,
} from '../internal'

const Ctx = createContext<string>('default')

// Registry seams wired once, before any request opens (runtime-server wires a
// seam the first time a request finds its setter on globalThis).
const providers: Record<string, () => Map<string, unknown> | undefined> = {}

for (const key of [
  '__PYREON_STORE_SET_REGISTRY_PROVIDER__',
  '__PYREON_STATE_TREE_SET_REGISTRY_PROVIDER__',
  '__PYREON_STORAGE_SET_REGISTRY_PROVIDER__',
]) {
  ;(globalThis as Record<string, unknown>)[key] = (provider: () => Map<string, unknown> | undefined) => {
    providers[key] = provider
  }
}

async function drain(stream: ReadableStream<string>): Promise<string> {
  let out = ''
  for await (const chunk of stream as unknown as AsyncIterable<string>) out += chunk

  return out
}

describe('_openRequestScope', () => {
  it('opens a scope for a request: an owner, provide() frames a later render of it sees', async () => {
    const req = new Request('http://localhost/')
    const scope = _openRequestScope(req)
    const owner = await scope.run(async () => {
      provide(Ctx, 'from-middleware')
      return _requestOwner()
    })
    expect(owner).not.toBeNull()
    // Re-entered later (the dev server renders from another Connect middleware).
    const html = await scope.run(() => renderToString(h(() => h('i', null, useContext(Ctx)), null)))
    expect(html).toBe('<i>from-middleware</i>')
    expect(await scope.run(async () => _requestOwner())).toBe(owner)
    scope.release()
    expect(_requestOwner()).toBeNull()
  })

  it('a nested entry for the SAME request joins it; one for another request gets its own scope', async () => {
    const req = new Request('http://localhost/')
    const outer = _openRequestScope(req)
    const [same, other] = await outer.run(async () => {
      const a = _openRequestScope(req)
      const b = _openRequestScope(new Request('http://localhost/revalidate'))
      const owners = [await a.run(async () => _requestOwner()), await b.run(async () => _requestOwner())]
      a.release()
      b.release()

      return owners
    })
    const own = await outer.run(async () => _requestOwner())
    expect(same).toBe(own)
    expect(other).not.toBe(own)
    outer.release()
  })

  it('a linked sub-request (a form action re-render) joins its parent’s scope', async () => {
    const post = new Request('http://localhost/', { method: 'POST' })
    const get = new Request('http://localhost/')
    _linkSubrequest(get, post)
    const scope = _openRequestScope(post)
    const [parent, child] = await scope.run(async () => {
      const sub = _openRequestScope(get)
      const owners = [_requestOwner(), await sub.run(async () => _requestOwner())]
      sub.release()

      return owners
    })
    expect(child).toBe(parent)
    scope.release()
  })

  it('inside a bare request context (no Request) an entry opens its own scope', async () => {
    const [ambient, entry] = await runWithRequestContext(async () => {
      const scope = _openRequestScope(new Request('http://localhost/'))
      const owners = [_requestOwner(), await scope.run(async () => _requestOwner())]
      scope.release()

      return owners
    })
    expect(entry).not.toBe(ambient)
  })

  it('ends on the last hold: release is idempotent, and a stream started in the scope holds it until it ends', async () => {
    const base = signal(0)
    let runs = 0
    const scope = _openRequestScope(new Request('http://localhost/'))
    const stream = scope.run(() => {
      effect(() => {
        base()
        runs++
      })

      return renderToStream(h('p', null, 'x'))
    })
    scope.release()
    scope.release()
    base.set(1)
    expect(runs, 'the stream still holds the request').toBe(2)
    expect(await drain(stream)).toBe('<p>x</p>')
    base.set(2)
    expect(runs, 'disposed once the stream ended').toBe(2)
  })

  it('a joined hold keeps the scope open past the opener’s release', async () => {
    const req = new Request('http://localhost/')
    const outer = _openRequestScope(req)
    const base = signal(0)
    let runs = 0
    const inner = outer.run(() => _openRequestScope(req))
    outer.run(() =>
      effect(() => {
        base()
        runs++
      }),
    )
    outer.release()
    base.set(1)
    expect(runs).toBe(2)
    inner.release()
    base.set(2)
    expect(runs).toBe(2)
  })
})

describe('_inRequestScope', () => {
  it('joins the scope a server entry opened for the SAME request: provide() frames and the owner carry over', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    const [owner, joined, value] = await scope.run(async () => {
      provide(Ctx, 'entry')
      const o = _requestOwner()
      const [j, v] = await _inRequestScope(async () => [_requestOwner(), useContext(Ctx)] as const, request)

      return [o, j, v] as const
    })
    expect(joined).toBe(owner)
    expect(value).toBe('entry')
    scope.release()
  })

  it('a step that names no request, or another request, never joins the active one (#5012 review)', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    const [owner, unnamed, other, linked] = await scope.run(async () => {
      provide(Ctx, 'entry')
      const step = () => _inRequestScope(async () => [_requestOwner(), useContext(Ctx)] as const, undefined)
      const sub = new Request('http://localhost/sub')
      _linkSubrequest(sub, request)

      return [
        _requestOwner(),
        await step(),
        await _inRequestScope(async () => [_requestOwner(), useContext(Ctx)] as const, new Request('http://localhost/b')),
        await _inRequestScope(async () => _requestOwner(), sub),
      ] as const
    })
    expect(unnamed[0]).not.toBe(owner)
    expect(unnamed[1]).toBe('default')
    expect(other[0]).not.toBe(owner)
    expect(other[1]).toBe('default')
    expect(linked).toBe(owner)
    scope.release()
  })

  it('outside a server entry it opens a fresh scope per call (SSG, a test)', async () => {
    const a = await _inRequestScope(async () => _requestOwner())
    const b = await _inRequestScope(async () => _requestOwner())
    expect(a).not.toBeNull()
    expect(a).not.toBe(b)
    // Inside a bare `runWithRequestContext` too: it is not a server entry.
    const [ambient, step] = await runWithRequestContext(async () => [
      _requestOwner(),
      await _inRequestScope(async () => _requestOwner()),
    ])
    expect(step).not.toBe(ambient)
  })

  it('releases its hold when the step throws', async () => {
    const scope = _openRequestScope(new Request('http://localhost/'))
    const base = signal(0)
    let runs = 0
    await scope.run(async () => {
      effect(() => {
        base()
        runs++
      })
      await expect(_inRequestScope(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    })
    scope.release()
    base.set(1)
    expect(runs).toBe(1)
  })
})

describe('#5012 review: different requests, ended requests', () => {
  const stylerBag = () =>
    (globalThis as { __PYREON_STYLER_REQUEST_STATE__?: () => unknown }).__PYREON_STYLER_REQUEST_STATE__?.()

  it('a different request opened inside a request gets its OWN styler bag, never its trigger', async () => {
    const trigger = _openRequestScope(new Request('http://localhost/a'))
    const [outer, inner, same] = await trigger.run(async () => {
      const other = _openRequestScope(new Request('http://localhost/revalidate'))
      const sameReq = _openRequestScope(new Request('http://localhost/b'))
      const bags = [stylerBag(), other.run(() => stylerBag()), sameReq.run(() => stylerBag())] as const
      other.release()
      sameReq.release()

      return bags
    })
    trigger.release()
    expect(outer).toBeDefined()
    expect(inner).toBeDefined()
    expect(inner).not.toBe(outer)
    expect(same).not.toBe(outer)
  })

  it('dev: an effect created under an ENDED request scope warns once (it never re-runs)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const s = signal(0)
      const scope = _openRequestScope(new Request('http://localhost/'))
      let later!: () => void
      await scope.run(async () => {
        later = () => {
          effect(() => {
            s()
          })
          effect(() => {
            s()
          })
        }
      })
      scope.release()
      scope.run(() => later())
      const hits = warn.mock.calls.filter((c) => String(c[0]).includes('was created after its server request ended'))
      expect(hits).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('#5012 review: render phase, per-visitor reads, held bodies', () => {
  const seam = () =>
    (globalThis as { __PYREON_REQUEST_PHASE__?: { phase(): number; perVisitor(what: string): void } })
      .__PYREON_REQUEST_PHASE__!

  it('phase: 0 outside an entry request, 1 outside its render, 2 in the render frame, 0 once it ended', async () => {
    expect(seam().phase()).toBe(0)
    await runWithRequestContext(async () => expect(seam().phase()).toBe(0))
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    const seen = await scope.run(async () => {
      const before = seam().phase()
      const during = await _inRequestScope(async () => {
        _beginRender()
        return seam().phase()
      }, request)
      // Back in the middleware's frame after the render: still not the render.
      return [before, during, seam().phase()]
    })
    expect(seen).toEqual([1, 2, 1])
    scope.release()
    expect(scope.run(() => seam().phase())).toBe(0)
    _beginRender() // no-op outside a request
  })

  it('perVisitor: the first reason wins, read back with _requestPerVisitor; never outside an entry', async () => {
    seam().perVisitor('ignored outside')
    expect(_requestPerVisitor()).toBeUndefined()
    const scope = _openRequestScope(new Request('http://localhost/'))
    const reason = await scope.run(async () => {
      seam().perVisitor('store "a"')
      seam().perVisitor('store "b"')
      // A late boundary fork shares the entry state.
      return _requestPerVisitor()
    })
    expect(reason).toBe('store "a"')
    scope.release()
  })

  const read = async (res: Response): Promise<string> => new Response(res.body).text()
  const SSE = { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }

  it('_holdResponseBody: holds the request until the body ends; the body is pulled in the request scope', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    let ownerInPull: unknown = 'unset'
    let ended = false
    const held = scope.run(() => {
      effect(() => {
        void ended
      })
      let n = 0
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          ownerInPull = _requestOwner()
          n++
          if (n > 2) c.close()
          else c.enqueue(new TextEncoder().encode(`${n}`))
        },
      })

      return _holdResponseBody(new Response(body, { status: 201, headers: { 'x-a': '1', 'content-type': 'text/event-stream' } }), request)
    })
    const owner = scope.run(() => _requestOwner())
    scope.release()
    expect(held.status).toBe(201)
    expect(held.headers.get('x-a')).toBe('1')
    // Still open: the opener released, the body holds it.
    expect(scope.run(() => (globalThis as never as { __PYREON_REQUEST_PHASE__: { phase(): number } }).__PYREON_REQUEST_PHASE__.phase())).toBe(1)
    expect(await read(held)).toBe('12')
    ended = true
    expect(ownerInPull).toBe(owner)
    expect(scope.run(() => seam().phase())).toBe(0)
  })

  it('_holdResponseBody: a body error, a cancel, an abort and an already-aborted signal each release once', async () => {
    const phaseAfter = async (make: (request: Request) => Promise<void>, signal?: AbortSignal) => {
      const request = new Request('http://localhost/', signal ? { signal } : {})
      const scope = _openRequestScope(request)
      await scope.run(() => make(request))
      scope.release()

      return scope.run(() => seam().phase())
    }
    // error
    expect(
      await phaseAfter(async (request) => {
        const held = _holdResponseBody(
          new Response(new ReadableStream({ pull: () => Promise.reject(new Error('broken')) }), SSE),
          request,
        )
        await expect(read(held)).rejects.toThrow('broken')
      }),
    ).toBe(0)
    // cancel
    let cancelled = 0
    expect(
      await phaseAfter(async (request) => {
        const held = _holdResponseBody(new Response(new ReadableStream({ cancel: () => void cancelled++ }), SSE), request)
        await held.body!.cancel('gone')
      }),
    ).toBe(0)
    expect(cancelled).toBe(1)
    // abort
    const gone = new AbortController()
    let heldAbort!: Response
    const request = new Request('http://localhost/', { signal: gone.signal })
    const scope = _openRequestScope(request)
    scope.run(() => {
      heldAbort = _holdResponseBody(new Response(new ReadableStream({}), SSE), request)
    })
    scope.release()
    expect(scope.run(() => seam().phase())).toBe(1)
    gone.abort()
    expect(scope.run(() => seam().phase())).toBe(0)
    expect(heldAbort).toBeInstanceOf(Response)
    // already aborted
    const dead = new AbortController()
    dead.abort()
    expect(
      await phaseAfter(async (r) => {
        _holdResponseBody(new Response(new ReadableStream({}), SSE), r)
      }, dead.signal),
    ).toBe(0)
  })

  it('_holdResponseBody: a response with no body is returned as is', () => {
    const res = new Response(null, { status: 204 })
    expect(_holdResponseBody(res, new Request('http://localhost/'))).toBe(res)
  })

  it('_holdResponseBody: anything but server-sent events is returned AS IS, its body never touched (Bun wire, #5031 review)', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    const bodies: [string, () => Response][] = [
      ['string', () => new Response('hello')],
      ['json', () => Response.json({ a: 1 })],
      ['blob', () => new Response(new Blob(['b'], { type: 'a/b' }))],
      ['buffer', () => new Response(new Uint8Array([1]).buffer)],
      ['form', () => new Response(new URLSearchParams('a=1'))],
      ['stream', () => new Response(new ReadableStream({ start: (c) => c.close() }))],
      ['ndjson', () => new Response(new ReadableStream({ start: (c) => c.close() }), { headers: { 'content-type': 'application/x-ndjson' } })],
    ]
    for (const [, make] of bodies) {
      const res = make()
      // A getter spy: the decision must not read `.body` (Bun then drops the
      // implicit Content-Type and the sendfile / Range path).
      let bodyRead = false
      const body = Object.getOwnPropertyDescriptor(Response.prototype, 'body')!
      Object.defineProperty(res, 'body', { get() { bodyRead = true; return body.get!.call(this) }, configurable: true })
      expect(scope.run(() => _holdResponseBody(res, request))).toBe(res)
      expect(bodyRead).toBe(false)
    }
    // Nothing held: the opener's release ends the request.
    scope.release()
    expect(scope.run(() => seam().phase())).toBe(0)
  })

  it('_holdResponseBody: a HEAD request’s answer (no body sent) is returned as is, not even its headers read', () => {
    const request = new Request('http://localhost/', { method: 'HEAD' })
    const scope = _openRequestScope(request)
    const res = new Response(new ReadableStream({}), SSE)
    let headersRead = false
    const headers = Object.getOwnPropertyDescriptor(Response.prototype, 'headers')!
    Object.defineProperty(res, 'headers', { get() { headersRead = true; return headers.get!.call(this) }, configurable: true })
    expect(scope.run(() => _holdResponseBody(res, request))).toBe(res)
    expect(headersRead).toBe(false)
    scope.release()
    expect(scope.run(() => seam().phase())).toBe(0)
  })

  it('_releaseResponseBody: a held body REPLACED unread ends its hold; one a replacement pipes keeps it; others untouched', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    let cancelled = 0
    const held = scope.run(() => _holdResponseBody(new Response(new ReadableStream({ cancel: () => void cancelled++ }), SSE), request))
    scope.release()
    expect(scope.run(() => seam().phase())).toBe(1)
    _releaseResponseBody(held)
    await new Promise((r) => setTimeout(r, 0))
    expect(scope.run(() => seam().phase())).toBe(0)
    expect(cancelled).toBe(1)
    _releaseResponseBody(held) // idempotent
    // Piped by the replacement (compression): still held until that read ends.
    const request2 = new Request('http://localhost/')
    const scope2 = _openRequestScope(request2)
    const held2 = scope2.run(() =>
      _holdResponseBody(new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode('x')); c.close() } }), SSE), request2),
    )
    scope2.release()
    const piped = new Response(held2.body!.pipeThrough(new TransformStream()))
    _releaseResponseBody(held2)
    expect(scope2.run(() => seam().phase())).toBe(1)
    expect(await piped.text()).toBe('x')
    expect(scope2.run(() => seam().phase())).toBe(0)
    // Not held: never touched.
    const plain = new Response('p')
    _releaseResponseBody(plain)
    expect(await plain.text()).toBe('p')
  })

  it('_releaseResponseBody from a SECOND copy of the module releases a body the first copy held (zero dev)', async () => {
    // `zero dev` holds through Vite's SSR copy and releases through the
    // config-side copy (`applyResponseHooks`): the held set is shared.
    vi.resetModules()
    const second = await import('../request-scope')
    expect(second._releaseResponseBody).not.toBe(_releaseResponseBody)
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    let cancelled = 0
    const held = scope.run(() => _holdResponseBody(new Response(new ReadableStream({ cancel: () => void cancelled++ }), SSE), request))
    scope.release()
    second._releaseResponseBody(held)
    await new Promise((r) => setTimeout(r, 0))
    expect(cancelled).toBe(1)
    expect(scope.run(() => seam().phase())).toBe(0)
  })

  it('_sharedCacheControl: per-visitor requests lose shared-cache directives; others and outside a request unchanged', async () => {
    expect(_sharedCacheControl('public, s-maxage=60')).toBe('public, s-maxage=60')
    const scope = _openRequestScope(new Request('http://localhost/'))
    const [clean, marked] = await scope.run(async () => {
      const before = _sharedCacheControl('public, max-age=0, s-maxage=60')
      seam().perVisitor('store "session"')

      return [
        before,
        [
          _sharedCacheControl('public, max-age=0, s-maxage=60, stale-while-revalidate=60'),
          _sharedCacheControl('Public,S-MaxAge=5, proxy-revalidate'),
          _sharedCacheControl('private, max-age=10'),
          _sharedCacheControl(null),
        ],
      ]
    })
    expect(clean).toBe('public, max-age=0, s-maxage=60')
    expect(marked).toEqual(['private, max-age=0, stale-while-revalidate=60', 'private', 'private, max-age=10', null])
    scope.release()
  })
})

describe('#5031 round 3: every request-scoped channel has a per-visitor decision', () => {
  it('LOCK: the registries a request isolates, and what each adds to the read-time rule', () => {
    // Adding a request-scoped registry fails here until it is decided whether
    // its values notify writes (`watchWrites`) and whether its package can
    // call an entry inert (`inertKey`). The rule itself (the render looking up
    // an entry created before it marks the request) applies to every one.
    // `@pyreon/query` (no registry seam) reports its own; context frames are
    // covered by the stack-depth check below.
    expect(REGISTRY_SEAMS.map((seam) => [seam.name, seam.watchWrites === true, seam.inertKey ?? null])).toEqual([
      ['store', true, null],
      ['storage', false, '__PYREON_STORAGE_ENTRY_INERT__'],
      ['state-tree', false, null],
    ])
  })

  it('a context frame pushed before the render marks the request, read before and after the render begins', async () => {
    const Ctx2 = createContext('x')
    const scope = _openRequestScope(new Request('http://localhost/'))
    const [before, after, clean] = await scope.run(async () => {
      const none = _requestPerVisitor()
      provide(Ctx2, 'alice')
      const pre = _requestPerVisitor()
      _beginRender()

      return [none, pre, _requestPerVisitor()]
    })
    scope.release()
    expect(before).toBeUndefined()
    expect(after).toBe('context provided before the render (provide() / pushContext in middleware)')
    expect(clean).toBe(after)
    // A frame pushed DURING the render is the render's own.
    const scope2 = _openRequestScope(new Request('http://localhost/'))
    const reason = await scope2.run(async () => {
      _beginRender()
      provide(Ctx2, 'render')

      return _requestPerVisitor()
    })
    scope2.release()
    expect(reason).toBeUndefined()
  })

  it('registries (#5031 round 4): an entry created before the render marks only when the render looks it up', async () => {
    const tree = () => providers.__PYREON_STATE_TREE_SET_REGISTRY_PROVIDER__!()!
    const run = async (lookup: boolean, streaming: boolean) => {
      const request = new Request('http://localhost/')
      const scope = _openRequestScope(request)
      try {
        return await scope.run(async () => {
          tree().set('cart', {}) // middleware creates it
          tree().get('cart') // …and reads it: before the render, not a mark
          const before = _requestPerVisitor()
          await _inRequestScope(async () => {
            _beginRender(streaming)
            tree().set('own', {}) // the render's own entry
            tree().get('own')
            if (lookup) tree().get('cart')
          }, request)

          return [before, _requestPerVisitor()]
        })
      } finally {
        scope.release()
      }
    }
    expect(await run(false, false)).toEqual([undefined, undefined])
    expect(await run(true, false)).toEqual([undefined, 'state-tree "cart"'])
    // A streamed page decides before its body renders: any entry created before it.
    expect(await run(false, true)).toEqual([undefined, 'state-tree "cart"'])
  })

  it('#5031 round 5: middleware work still running after the render began is never the render', async () => {
    const provider = () => providers.__PYREON_STATE_TREE_SET_REGISTRY_PROVIDER__!()
    const request = new Request('http://localhost/late')
    const scope = _openRequestScope(request)
    const [during, after, phases] = await scope.run(async () => {
      const seam = (globalThis as { __PYREON_REQUEST_PHASE__?: { phase(): number } }).__PYREON_REQUEST_PHASE__!
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      // An un-awaited middleware continuation, started before the render.
      const late = gate.then(() => {
        const phase = seam.phase()
        provider()!.set('session', { user: 'alice' })
        return phase
      })
      let during: string | undefined
      let renderPhase = 0
      await _inRequestScope(async () => {
        _beginRender()
        renderPhase = seam.phase()
        provider()!.set('view', {}) // the render's own
        during = _requestPerVisitor()
        release()
        await late
        provider()!.get('session') // the render reads what the late write put there
      }, request)

      return [during, _requestPerVisitor(), [await late, renderPhase]]
    })
    scope.release()
    expect(during).toBeUndefined()
    expect(phases).toEqual([1, 2])
    expect(after).toBe('state-tree "session"')
  })

  it('#5031 round 5: a render joining a request that already ended gets a fresh scope, never the ended one', async () => {
    const request = new Request('http://localhost/ended')
    const scope = _openRequestScope(request)
    let resume!: () => void
    const parked = new Promise<void>((r) => (resume = r))
    let lateOwner: unknown
    let lateCtx: string | undefined
    const done = scope.run(async () => {
      provide(Ctx, 'visitor-state')
      void parked.then(() =>
        _inRequestScope(async () => {
          lateOwner = _requestOwner()
          lateCtx = useContext(Ctx)
        }, request),
      )
    })
    await done
    const owner = await scope.run(async () => _requestOwner())
    scope.release() // the response is done: the request ends
    resume()
    await new Promise((r) => setTimeout(r, 5))
    expect(lateOwner).not.toBeNull()
    expect(lateOwner).not.toBe(owner)
    expect(lateCtx).toBe('default')
  })

  it('an inert entry (its source absent from the request) is dropped when the render looks it up: the render builds its own', async () => {
    const g = globalThis as Record<string, unknown>
    const provider = () => providers.__PYREON_STORAGE_SET_REGISTRY_PROVIDER__!()
    g.__PYREON_STORAGE_ENTRY_INERT__ = (_key: string, value: unknown) => (value as { pristine?: boolean }).pristine === true
    try {
      const request = new Request('http://localhost/')
      const scope = _openRequestScope(request)
      const result = await scope.run(async () => {
        const fromMiddleware = { pristine: true, value: 'alice@x' } // a default derived from the visitor
        provider()!.set('entry:cookie:greet', fromMiddleware)
        provider()!.set('entry:cookie:sid', { pristine: false, value: 'alice' }) // a cookie the request sent

        return _inRequestScope(async () => {
          _beginRender()
          const seen = provider()!.get('entry:cookie:greet')
          const stillThere = provider()!.has('entry:cookie:greet')
          const reasonInert = _requestPerVisitor()
          provider()!.get('entry:cookie:sid')

          return [seen, stillThere, reasonInert, _requestPerVisitor()]
        }, request)
      })
      scope.release()
      expect(result).toEqual([undefined, false, undefined, 'storage "entry:cookie:sid"'])
    } finally {
      delete g.__PYREON_STORAGE_ENTRY_INERT__
    }
  })

  it('production sends only the channel kind in the header; development the full reason', () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(_perVisitorHeaderValue('storage "entry:cookie:sid"')).toBe('storage')
      expect(_perVisitorHeaderValue('context provided before the render (provide() / pushContext in middleware)')).toBe('context')
    } finally {
      vi.unstubAllEnvs()
    }
    expect(_perVisitorHeaderValue('storage "entry:cookie:sid"')).toBe('storage "entry:cookie:sid"')
  })

  it('the reason header value is printable ASCII', () => {
    expect(_perVisitorHeaderValue('store "s\u00e9ssion"\n')).toBe('store "s?ssion"?')
  })
})

describe('a second copy of request-scope.ts (zero aliases the package to a path) reaches the loaded renderer', () => {
  it('opens a real scope: middleware locals provided in it reach a render', async () => {
    const path = '../request-scope.ts?second-copy'
    const copy = (await import(/* @vite-ignore */ path)) as typeof import('../request-scope')
    const scope = copy._openRequestScope(new Request('http://localhost/copy'))
    const [owner, html] = await scope.run(async () => {
      provide(Ctx, 'from-middleware')
      const Read = () => h('p', null, useContext(Ctx))

      return [_requestOwner(), await renderToString(h(Read, null))] as const
    })
    scope.release()
    expect(owner).not.toBeNull()
    expect(html).toContain('from-middleware')
  })
})

describe('#5031 round 5: the render has its own styler bag', () => {
  it('rules middleware inserted are not the page’s', async () => {
    const bagOf = () =>
      (globalThis as { __PYREON_STYLER_REQUEST_STATE__?: () => Record<string, unknown> | undefined }).__PYREON_STYLER_REQUEST_STATE__!()
    const request = new Request('http://localhost/styles')
    const scope = _openRequestScope(request)
    const [mw, render] = await scope.run(async () => {
      const mwBag = bagOf()!
      mwBag.fromMiddleware = '.alice{color:red}'
      const renderBag = await _inRequestScope(async () => {
        _beginRender()
        return bagOf()
      }, request)

      return [mwBag, renderBag]
    })
    scope.release()
    expect(render).toBeDefined()
    expect(render).not.toBe(mw)
    expect(render!.fromMiddleware).toBeUndefined()
  })
})

describe('#5031 round 5: a per-visitor response grants no shared cache permission in any header', () => {
  type Seam = { perVisitor(what: string): void; createdBeforeRender(what: string): void; renderBegun(): boolean }
  const seam = () => (globalThis as { __PYREON_REQUEST_PHASE__?: Seam }).__PYREON_REQUEST_PHASE__!

  it('strips every targeted CDN header and makes Cache-Control private (set when absent)', async () => {
    const scope = _openRequestScope(new Request('http://localhost/h'))
    const [marked, absent, clean, known] = await scope.run(async () => {
      const anon = new Headers({ 'cache-control': 'public, s-maxage=60', 'cdn-cache-control': 'max-age=60' })
      const unchanged = _privateIfPerVisitor(anon)
      // `known`: a stored per-visitor page, whatever the active request says.
      const stored = new Headers({ 'cache-control': 'public' })
      _privateIfPerVisitor(stored, 'store')
      seam().perVisitor('store "session"')
      const h = new Headers({
        'cache-control': 'public, s-maxage=60, max-age=10',
        'CDN-Cache-Control': 'public, max-age=60',
        'Vercel-CDN-Cache-Control': 'max-age=60',
        'surrogate-control': 'max-age=60',
        'edge-control': 'cache-maxage=60s',
        'x-accel-expires': '60',
        expires: 'Thu, 01 Jan 2099 00:00:00 GMT',
      })
      _privateIfPerVisitor(h)
      const none = new Headers()
      _privateIfPerVisitor(none)
      const already = new Headers({ 'cache-control': 'private' })

      return [h, none, [unchanged, _privateIfPerVisitor(already), anon.get('cdn-cache-control')], stored]
    })
    scope.release()
    expect(Object.fromEntries(marked as Headers)).toEqual({
      'cache-control': 'private, max-age=10',
      expires: 'Thu, 01 Jan 2099 00:00:00 GMT',
      'x-pyreon-per-visitor': 'store "session"',
    })
    expect((absent as Headers).get('cache-control')).toBe('private')
    expect(clean).toEqual([false, false, 'max-age=60'])
    expect((known as Headers).get('cache-control')).toBe('private')
    expect((known as Headers).get('x-pyreon-per-visitor')).toBe('store')
  })

  it('stream: a query (or any package state) created before the render marks the streamed page; renderBegun is per request', async () => {
    const request = new Request('http://localhost/stream')
    const scope = _openRequestScope(request)
    const [begunBefore, inRender, nested, reason] = await scope.run(async () => {
      const before = seam().renderBegun()
      seam().createdBeforeRender('query ["me"]')
      const [during, inner] = await _inRequestScope(async () => {
        _beginRender(true)
        // A render inside the render (a fragment) stays the render.
        const innerPhase = await _inRequestScope(async () => (globalThis as { __PYREON_REQUEST_PHASE__?: { phase(): number } }).__PYREON_REQUEST_PHASE__!.phase(), request)
        return [seam().renderBegun(), innerPhase]
      }, request)

      return [before, during, inner, _requestPerVisitor()]
    })
    scope.release()
    expect([begunBefore, inRender, nested]).toEqual([false, true, 2])
    expect(reason).toBe('query ["me"]')
  })
})

describe('#5031 round 5: registry paths', () => {
  type Seam = { preRender(map: Map<string, unknown>, key: string): boolean }
  const seam = () => (globalThis as { __PYREON_REQUEST_PHASE__?: Seam }).__PYREON_REQUEST_PHASE__!
  const store = () => providers.__PYREON_STORE_SET_REGISTRY_PROVIDER__!()!
  const storage = () => providers.__PYREON_STORAGE_SET_REGISTRY_PROVIDER__!()!

  /** A value shaped like a store: `subscribe(cb)` returning its unsubscribe. */
  function fakeStore(fireAtOnce = false) {
    const subs = new Set<() => void>()
    let unsubscribed = 0
    return {
      subscribe(cb: () => void) {
        subs.add(cb)
        if (fireAtOnce) cb()
        return () => {
          unsubscribed++
          subs.delete(cb)
        }
      },
      write: () => {
        for (const cb of [...subs]) cb()
      },
      get unsubscribed() {
        return unsubscribed
      },
    }
  }

  it('a write to a store created before the render marks the request, once; preRender reports what was created outside the render', async () => {
    const request = new Request('http://localhost/watch')
    const scope = _openRequestScope(request)
    const out = await scope.run(async () => {
      const session = fakeStore()
      const eager = fakeStore(true)
      store().set('session', session)
      store().set('eager', eager) // a subscribe that notifies at once: unsubscribed at once
      const before = _requestPerVisitor()
      session.write()
      session.write()
      const pre = [seam().preRender(store(), 'session'), seam().preRender(new Map(), 'session')]

      return [before, _requestPerVisitor(), session.unsubscribed, eager.unsubscribed, pre]
    })
    scope.release()
    expect(out).toEqual(['store "eager"', 'store "eager"', 1, 1, [true, false]])
  })

  it('a frame outside the render READING after the render began marks the request and keeps the entry out of the page', async () => {
    const request = new Request('http://localhost/late-read')
    const scope = _openRequestScope(request)
    const out = await scope.run(async () => {
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      const late = gate.then(() => store().get('cart'))
      await _inRequestScope(async () => {
        _beginRender()
        store().set('cart', { items: [] }) // the render creates it
        release()
        await late
      }, request)

      return [_requestPerVisitor(), seam().preRender(store(), 'cart')]
    })
    scope.release()
    expect(out).toEqual(['store "cart"', true])
  })

  it('stream: an inert entry created before the render does not mark the streamed page', async () => {
    const g = globalThis as Record<string, unknown>
    g.__PYREON_STORAGE_ENTRY_INERT__ = (_key: string, value: unknown) => (value as { pristine?: boolean }).pristine === true
    try {
      const request = new Request('http://localhost/stream-inert')
      const scope = _openRequestScope(request)
      const reason = await scope.run(async () => {
        storage().set('entry:cookie:greet', { pristine: true })
        return _inRequestScope(async () => {
          _beginRender(true)
          return _requestPerVisitor()
        }, request)
      })
      scope.release()
      expect(reason).toBeUndefined()
    } finally {
      delete g.__PYREON_STORAGE_ENTRY_INERT__
    }
  })

  it('a registry disposer that throws is reported, never thrown out of the request end', async () => {
    const g = globalThis as Record<string, unknown>
    const prev = g.__PYREON_STORE_DISPOSE_REGISTRY__
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    g.__PYREON_STORE_DISPOSE_REGISTRY__ = () => {
      throw new Error('boom')
    }
    try {
      const scope = _openRequestScope(new Request('http://localhost/dispose'))
      await scope.run(async () => void store().set('x', {}))
      expect(() => scope.release()).not.toThrow()
      expect(String(error.mock.calls[0]?.[0])).toContain('Disposing the request registry')
    } finally {
      g.__PYREON_STORE_DISPOSE_REGISTRY__ = prev
      error.mockRestore()
    }
  })
})
