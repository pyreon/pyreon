// @vitest-environment node
//
// #5012 / #5031 review: on a server, a store created BEFORE the page render is
// never serialised into the page unless it declares `sendToPage` (deny by
// default), and the render READING it (or a write to it) reports the request
// as per-visitor, however its data got there. Driven through the real
// `@pyreon/runtime-server` request scope.
import { signal } from '@pyreon/reactivity'
import '@pyreon/runtime-server'
import { _beginRender, _inRequestScope, _openRequestScope, _requestPerVisitor } from '@pyreon/runtime-server/internal'
import { describe, expect, it, vi } from 'vitest'
import { defineSchemaStore, defineStore, dehydrateStores } from '../index'

interface Req {
  /** Run `fn` as the request's page render (its own frame, as `renderPage` does). */
  render(fn: () => void | Promise<void>): Promise<void>
  /** Why the request is per-visitor so far. */
  reason(): string | undefined
}

/** Run `fn` inside a server entry's request scope, as `createHandler` does. */
async function inRequest(fn: (req: Req) => void | Promise<void>): Promise<void> {
  const request = new Request('http://x/')
  const scope = _openRequestScope(request)
  const render = (body: () => void | Promise<void>) =>
    _inRequestScope(async () => {
      _beginRender()
      await body()
    }, request)
  try {
    await scope.run(async () => fn({ render, reason: () => _requestPerVisitor() }))
  } finally {
    scope.release()
  }
}

describe('store use per request phase', () => {
  it('deny by default: a store created before the render is never serialised, even when the render reads it', async () => {
    const useSession = defineStore('phase-session', () => ({ user: signal<string | null>(null) }))
    const useSecret = defineStore('phase-secret', () => ({ token: signal('t') }))
    const useView = defineStore('phase-view', () => ({ tab: signal('home') }))
    await inRequest(async (req) => {
      useSession().store.user.set('alice') // middleware
      useSecret().store.token.set('tok-alice') // middleware, never rendered
      // Known before the render: the first store middleware wrote.
      expect(req.reason()).toBe('store "phase-session"')
      await req.render(async () => {
        expect(useSession().store.user()).toBe('alice') // the layout renders it
        useView() // created by the render
        expect(dehydrateStores()).toEqual({ 'phase-view': { tab: 'home' } })
      })
    })
  })

  it('#5031 round 4: the render READING a store created before it marks the request, however it was written (S1–S3)', async () => {
    const useInPlace = defineStore('phase-inplace', () => ({ session: signal<{ user: string | null }>({ user: null }) }))
    const useSameRef = defineStore('phase-sameref', () => ({ session: signal<{ user: string | null }>({ user: null }) }))
    const usePlain = defineStore('phase-plain', () => ({ meta: { user: '' }, n: signal(0) }))
    for (const [use, write] of [
      [useInPlace, () => (useInPlace().store.session().user = 'alice')],
      [useSameRef, () => useSameRef().store.session.update((s) => ((s.user = 'alice'), s))],
      [usePlain, () => (usePlain().store.meta.user = 'alice')],
    ] as const) {
      await inRequest(async (req) => {
        write()
        await req.render(async () => {
          // No change notification: nothing known yet. The page reads it:
          expect(req.reason()).toBeUndefined()
          use()
          expect(req.reason()).toMatch(/^store "phase-/)
          expect(dehydrateStores()).toEqual({})
        })
      })
    }
  })

  it('a store created before the render that the render never reads, never written, does not mark', async () => {
    const useGuard = defineStore('phase-guard', () => ({ user: signal<string | null>(null) }))
    const usePage = defineStore('phase-page', () => ({ n: signal(1) }))
    await inRequest(async (req) => {
      expect(useGuard().store.user()).toBeNull() // an auth guard reads it
      await req.render(async () => {
        usePage()
        expect(req.reason()).toBeUndefined()
        expect(dehydrateStores()).toEqual({ 'phase-page': { n: 1 } })
      })
    })
  })

  it('a write that lands after the render began (S4) is still a store created before the render', async () => {
    const useLate = defineStore('phase-late', () => ({ user: signal<string | null>(null) }))
    await inRequest(async (req) => {
      const s = useLate()
      const late = Promise.resolve().then(() => s.store.user.set('alice'))
      await req.render(async () => {
        await late
        expect(req.reason()).toBe('store "phase-late"')
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('#5031 round 5 (F2a): middleware work still running writes a store the RENDER created: per-visitor, denied', async () => {
    const useMine = defineStore('phase-late-render', () => ({ user: signal<string | null>(null) }))
    await inRequest(async (req) => {
      const late = new Promise<void>((r) => setTimeout(r, 1)).then(() => useMine().store.user.set('alice'))
      await req.render(async () => {
        useMine() // the render creates it
        expect(req.reason()).toBeUndefined()
        await late
        expect(req.reason()).toBe('store "phase-late-render"')
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('sendToPage: opts a pre-render store in, with ONLY the listed fields (a token beside them stays on the server)', async () => {
    const useAuth = defineStore(
      'phase-auth',
      () => ({ user: signal<string | null>(null), accessToken: signal<string | null>(null) }),
      { sendToPage: ['user'] },
    )
    const useCart = defineStore('phase-cart', () => ({ items: signal<string[]>([]), note: signal('n') }), {
      // A listed name that is not state (a stale list) is skipped.
      sendToPage: ['items', 'gone' as 'items'],
    })
    await inRequest(async (req) => {
      useAuth().store.user.set('alice')
      useAuth().store.accessToken.set('SECRET')
      await req.render(async () => {
        useCart().store.items.set(['apple'])
        expect(dehydrateStores()).toEqual({ 'phase-auth': { user: 'alice' }, 'phase-cart': { items: ['apple'] } })
        expect(req.reason()).toBe('store "phase-auth"')
      })
    })
  })

  it('a pre-render sendToPage store only read (never written) marks the request when serialised', async () => {
    const useView = defineStore('phase-view-sent', () => ({ tab: signal('home') }), { sendToPage: ['tab'] })
    await inRequest(async (req) => {
      useView()
      await req.render(async () => {
        expect(req.reason()).toBeUndefined()
        expect(dehydrateStores()).toEqual({ 'phase-view-sent': { tab: 'home' } })
        expect(req.reason()).toBe('store "phase-view-sent"')
      })
    })
  })

  it('dev: a render reading a pre-render store (not sendToPage) warns once, naming the store and the fixes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const useMe = defineStore('phase-me', () => ({ name: signal('bob') }))
    const useOk = defineStore('phase-me-ok', () => ({ name: signal('bob') }), { sendToPage: ['name'] })
    await inRequest(async (req) => {
      useMe().store.name.set('alice')
      useMe() // middleware using it again: not the render, no warning
      useOk().store.name.set('alice')
      expect(warn).not.toHaveBeenCalled()
      await req.render(async () => {
        useMe()
        useMe()
        useOk()
      })
    })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('Store "phase-me" was created before the page render')
    expect(String(warn.mock.calls[0]![0])).toContain("sendToPage: ['field']")
    warn.mockRestore()
  })

  it('dev: a shareAcrossRequests store whose setup uses a per-request store warns once (it would keep the first request’s)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const usePerReq = defineStore('phase-per-req', () => ({ v: signal(1) }))
    const useSharedBad = defineStore('phase-shared-bad', () => ({ inner: signal(usePerReq()) }), {
      shareAcrossRequests: true,
    })
    await inRequest(() => {
      useSharedBad()
      useSharedBad()
    })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('"phase-shared-bad"')
    expect(String(warn.mock.calls[0]![0])).toContain('"phase-per-req"')
    // Outside a request (one registry for all) there is nothing to capture.
    const useSharedOk = defineStore('phase-shared-ok', () => ({ inner: signal(usePerReq()) }), {
      shareAcrossRequests: true,
    })
    useSharedOk()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('a store middleware only WROTE serialises nothing and marks the request per-visitor before the render', async () => {
    const useOnlyMw = defineStore('phase-only-mw', () => ({ n: signal(1) }))
    await inRequest(async (req) => {
      useOnlyMw().store.n.set(2)
      expect(req.reason()).toBe('store "phase-only-mw"')
      await req.render(async () => {
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('#5031 round 4: a store middleware only created or READ is denied, and marks once the render reads it (probeC3)', async () => {
    const useCart = defineStore('phase-read-cart', () => ({ items: signal<string[]>([]) }))
    await inRequest(async (req) => {
      expect(useCart().store.items()).toEqual([]) // a guard reads it
      await req.render(async () => {
        useCart().store.items.set(['from-loader']) // the loader fills it
        expect(req.reason()).toBe('store "phase-read-cart"')
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('patch before the render is a write; setting the value a field holds is not (but the store is still denied)', async () => {
    const usePatched = defineStore('phase-patched', () => ({ a: signal(1) }))
    const useReset = defineStore('phase-reset', () => ({ a: signal(1) }))
    await inRequest(async (req) => {
      useReset().store.a.set(1) // the value it holds: no change notification
      expect(req.reason()).toBeUndefined()
      usePatched().patch({ a: 2 })
      expect(req.reason()).toBe('store "phase-patched"')
      await req.render(async () => {
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('a server with DOM globals: tracking follows the request phase, never typeof document', async () => {
    const g2 = globalThis as { document?: unknown }
    const had = 'document' in g2
    const prev = g2.document
    g2.document = {}
    try {
      const usePre = defineStore('phase-dom-pre', () => ({ n: signal(1) }))
      const useCart = defineStore('phase-dom-cart', () => ({ items: signal<string[]>([]) }))
      await inRequest(async (req) => {
        usePre().store.n.set(5)
        await req.render(async () => {
          useCart().store.items.set(['apple'])
          expect(dehydrateStores()).toEqual({ 'phase-dom-cart': { items: ['apple'] } })
          expect(req.reason()).toBe('store "phase-dom-pre"')
        })
      })
    } finally {
      if (had) g2.document = prev
      else delete g2.document
    }
  })

  it('a shareAcrossRequests store lives outside the request registry, is never tracked or serialised', async () => {
    const useShared = defineStore('phase-shared', () => ({ hits: signal(0) }), { shareAcrossRequests: true })
    await inRequest(async (req) => {
      useShared().store.hits.set(1)
      await req.render(async () => {
        expect(useShared().store.hits()).toBe(1)
        expect(req.reason()).toBeUndefined()
        expect(dehydrateStores()).toEqual({})
      })
    })
    await inRequest(async (req) => {
      expect(useShared().store.hits()).toBe(1)
      await req.render(async () => {
        expect(dehydrateStores()).toEqual({})
      })
    })
  })

  it('outside any server request, nothing is tracked', () => {
    const usePlain = defineStore('phase-no-seam', () => ({ n: signal(2) }))
    expect(usePlain().store.n()).toBe(2)
    expect(dehydrateStores()['phase-no-seam']).toEqual({ n: 2 })
  })

  it('defineSchemaStore: sendToPage and shareAcrossRequests behave as on defineStore', async () => {
    type Auth = { user: string; token: string }
    const schema = {
      '~standard': { version: 1 as const, vendor: 'test', validate: (v: unknown) => ({ value: v as Auth }), types: undefined as unknown as { input: Auth; output: Auth } },
    }
    const useAuth = defineSchemaStore('phase-schema-auth', { schema, initial: { user: '', token: '' }, sendToPage: ['user'] })
    const useHits = defineSchemaStore('phase-schema-hits', {
      schema: { '~standard': { version: 1 as const, vendor: 'test', validate: (v: unknown) => ({ value: v as { n: number } }) } },
      initial: { n: 0 },
      shareAcrossRequests: true,
    })
    await inRequest(async (req) => {
      useAuth().set({ user: 'alice', token: 'SECRET' })
      useHits().set({ n: 1 })
      await req.render(async () => {
        expect(dehydrateStores()).toEqual({ 'phase-schema-auth': { user: 'alice' } })
      })
    })
    await inRequest(() => {
      expect(useHits().state).toEqual({ n: 1 })
    })
  })
})
