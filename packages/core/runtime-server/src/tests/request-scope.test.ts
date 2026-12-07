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
import { _beginRender, _holdResponseBody, _inRequestScope, _linkSubrequest, _openRequestScope, _requestPerVisitor } from '../internal'

const Ctx = createContext<string>('default')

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

  it('phase: 0 outside an entry request, 1 before its render, 2 during it, 0 once it ended', async () => {
    expect(seam().phase()).toBe(0)
    await runWithRequestContext(async () => expect(seam().phase()).toBe(0))
    const scope = _openRequestScope(new Request('http://localhost/'))
    const seen = await scope.run(async () => {
      const before = seam().phase()
      _beginRender()
      return [before, seam().phase()]
    })
    expect(seen).toEqual([1, 2])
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

  it('_holdResponseBody: holds the request until the body ends; the body is pulled in the request scope', async () => {
    const request = new Request('http://localhost/')
    const scope = _openRequestScope(request)
    let ownerInPull: unknown = 'unset'
    let ended = false
    const held = scope.run(() => {
      effect(() => {
        if (ended) return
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
      return _holdResponseBody(new Response(body, { status: 201, headers: { 'x-a': '1' } }), request)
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
          new Response(new ReadableStream({ pull: () => Promise.reject(new Error('broken')) })),
          request,
        )
        await expect(read(held)).rejects.toThrow('broken')
      }),
    ).toBe(0)
    // cancel
    let cancelled = 0
    expect(
      await phaseAfter(async (request) => {
        const held = _holdResponseBody(new Response(new ReadableStream({ cancel: () => void cancelled++ })), request)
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
      heldAbort = _holdResponseBody(new Response(new ReadableStream({})), request)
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
        _holdResponseBody(new Response(new ReadableStream({})), r)
      }, dead.signal),
    ).toBe(0)
  })

  it('_holdResponseBody: a response with no body is returned as is', () => {
    const res = new Response(null, { status: 204 })
    expect(_holdResponseBody(res, new Request('http://localhost/'))).toBe(res)
  })
})
