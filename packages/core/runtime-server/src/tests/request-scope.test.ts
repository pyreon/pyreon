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
import { describe, expect, it } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _inRequestScope, _linkSubrequest, _openRequestScope } from '../internal'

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
  it('joins the scope a server entry opened: provide() frames and the owner carry over', async () => {
    const scope = _openRequestScope(new Request('http://localhost/'))
    const [owner, joined, value] = await scope.run(async () => {
      provide(Ctx, 'entry')
      const o = _requestOwner()
      const [j, v] = await _inRequestScope(async () => [_requestOwner(), useContext(Ctx)] as const)

      return [o, j, v] as const
    })
    expect(joined).toBe(owner)
    expect(value).toBe('entry')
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
