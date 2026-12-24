/** Small parts of a request that other packages ask for: held here, in the package that has them. */
import { createContext, h, provide, Suspense, SuspenseBoundaryContext, useContext, withContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { _boundListener, _resetState, _unbound } from '@pyreon/reactivity/internal'
import { describe, expect, it, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'
import { _contextOfRequest, _copyResponse } from '../internal'
import { _openHandlerScope, type RequestScopeImpl } from '../request-scope'

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))
const text = (html: string): string => html.replace(/<[^>]*>/g, '')
const requestTo = (path: string): Request => new Request(`http://localhost${path}`)

describe('the list of what a reset clears', () => {
  type Held = ReturnType<typeof _resetState>['own']

  it('is one for each request, and none outside', async () => {
    const seen: Record<string, Held> = {}
    const visit = (name: string) =>
      runWithRequestContext(async () => {
        const state = _resetState()
        expect(state.own).toBeUndefined()
        const own = [name] as unknown as NonNullable<Held>
        state.own = own
        await tick()
        seen[name] = state.own
        expect(state.own).toBe(own)
      })
    await Promise.all([visit('one'), visit('two')])
    expect(seen).toEqual({ one: ['one'], two: ['two'] })

    // What is made outside a request belongs to no visitor
    _resetState().own = ['nobody'] as unknown as NonNullable<Held>
    expect(_resetState().own).toBeUndefined()
  })
})

describe('the request of a middleware context', () => {
  const impl = (globalThis as unknown as Record<symbol, RequestScopeImpl>)[Symbol.for('pyreon.request.scopeImpl')]!
  const isPrivate = (res: Response): boolean => res.headers.get('cache-control') === 'private, no-store'

  it('is the one that said so, also where another request is active', async () => {
    const ctx = {}
    const own = _openHandlerScope(requestTo('/own'))
    const other = _openHandlerScope(requestTo('/other'))
    await own.run(() => _contextOfRequest(ctx))
    // A queue that runs the work of several requests
    await other.run(() => impl.sessionMarker(ctx)())

    expect(isPrivate(other.run(() => other.finish(new Response('other'))))).toBe(false)
    expect(isPrivate(own.run(() => own.finish(new Response('own'))))).toBe(true)
  })

  it('is the active one for a context that nobody has named', async () => {
    const scope = _openHandlerScope(requestTo('/'))
    await scope.run(() => impl.sessionMarker({})())

    expect(isPrivate(scope.run(() => scope.finish(new Response('x'))))).toBe(true)
  })

  it('outside a request there is none to name', () => {
    expect(() => _contextOfRequest({})).not.toThrow()
  })
})

describe('the boundary that a component finds in a streamed page', () => {
  it('is there and asks for nothing: the server waits for the content itself', async () => {
    const found: unknown[] = []
    const Late = (async () => {
      await tick()
      const boundary = useContext(SuspenseBoundaryContext)!
      found.push(boundary.register(Promise.resolve() as never), boundary.pending(), boundary.fallback())

      return h('p', null, 'late')
    }) as never
    const page = h(Suspense, { fallback: 'wait' }, h(Late, null)) as VNodeChild
    const html = await new Response(renderToStream(page as never)).text()

    expect(found).toEqual([undefined, 0, null])
    expect(html).toContain('late')
  })
})

describe('a value that a computed provides', () => {
  const Name = createContext('nobody')

  it('is for what the computed calls, and not for the page around it', async () => {
    const Page = () => {
      provide(Name, 'page')
      const inside = computed(() => {
        let name = ''
        withContext(Name, 'own', () => {
          name = useContext(Name)
        })

        return name
      })

      return h('p', null, () => `${inside()} ${useContext(Name)}`)
    }

    expect(text(await renderToString(h(Page, null)))).toBe('own page')
  })

  it('is not for the page either when a component further up provides that one', async () => {
    const Reader = () => useContext(Name)
    const Below = () => {
      const inside = computed(() => {
        let name = ''
        withContext(Name, 'own', () => {
          name = useContext(Name)
        })

        return name
      })

      return h('p', null, () => `${inside()} `, h(Reader, null))
    }
    const Page = () => {
      provide(Name, 'page')

      return h(Below, null)
    }

    expect(text(await renderToString(h(Page, null)))).toBe('own page')
  })
})

describe('a listener that says it needs no request', () => {
  it('is called as it is, also when it is given as one of the application', async () => {
    const listener = vi.fn()
    await runWithRequestContext(async () => {
      expect(_unbound(listener)).toBe(listener)
      expect(_boundListener(listener)).toBe(listener)
      const other = () => {}
      expect(_boundListener(other)).not.toBe(other)
    })
  })

  it('and hears of a write', () => {
    const source = signal(0)
    const listener = vi.fn()
    const stop = source.subscribe(_unbound(listener))
    source.set(1)
    stop()

    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('_copyResponse', () => {
  it.each([
    ['with a type', 'body'],
    ['without one', new TextEncoder().encode('body')],
  ])('of an answer %s has the headers it gets, each cookie one of them, and the body', async (_name, body) => {
    const headers = new Headers({ 'x-one': '1' })
    headers.append('set-cookie', 'a=1')
    headers.append('set-cookie', 'b=2')
    const copy = _copyResponse(new Response(body, { status: 201, headers: { 'x-old': '1' } }), headers)

    expect([copy.status, copy.headers.get('x-one'), copy.headers.get('x-old')]).toEqual([201, '1', null])
    expect(copy.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(await copy.text()).toBe('body')
  })

  it('tells the platform again that the body is encoded', () => {
    const seen: unknown[] = []
    class PlatformResponse extends Response {
      constructor(body: BodyInit | null, init?: ResponseInit) {
        super(body, init)
        seen.push((init as { encodeBody?: string } | undefined)?.encodeBody)
      }
    }
    vi.stubGlobal('Response', PlatformResponse)
    try {
      const encoded = Object.assign(new PlatformResponse('x', { headers: { 'content-type': 'text/css' } }), { encodeBody: 'manual' })
      _copyResponse(encoded, new Headers({ 'content-type': 'text/css' }))
      _copyResponse(new PlatformResponse('x', { headers: { 'content-type': 'text/css' } }), new Headers())
    } finally {
      vi.unstubAllGlobals()
    }

    expect(seen).toEqual([undefined, 'manual', undefined, undefined])
  })
})
