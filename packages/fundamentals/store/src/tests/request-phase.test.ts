// @vitest-environment node
//
// #5012 review: on a server, a store created BEFORE the page render is never
// serialised into the page unless it declares `sendToPage` (deny by default),
// and creating one reports the request as per-visitor. Driven through the request-phase seam `@pyreon/runtime-server`
// publishes (`__PYREON_REQUEST_PHASE__`), faked here.
import { signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineSchemaStore, defineStore, dehydrateStores, setStoreRegistryProvider } from '../index'

type Seam = { phase(): number; perVisitor(what: string): void }
const g = globalThis as { __PYREON_REQUEST_PHASE__?: Seam }

function fakeRequest() {
  const registry = new Map<string, unknown>()
  const reasons: string[] = []
  let phase = 1
  g.__PYREON_REQUEST_PHASE__ = { phase: () => phase, perVisitor: (what) => void reasons.push(what) }
  setStoreRegistryProvider(() => registry)

  return { registry, reasons, render: () => (phase = 2), end: () => (phase = 0) }
}

afterEach(() => {
  delete g.__PYREON_REQUEST_PHASE__
  setStoreRegistryProvider(() => undefined)
})

describe('store use per request phase', () => {
  it('deny by default: a store WRITTEN before the render is never serialised, even when the render reads it', () => {
    const useSession = defineStore('phase-session', () => ({ user: signal<string | null>(null) }))
    const useSecret = defineStore('phase-secret', () => ({ token: signal('t') }))
    const useView = defineStore('phase-view', () => ({ tab: signal('home') }))
    const req = fakeRequest()
    useSession().store.user.set('alice') // middleware
    useSecret().store.token.set('tok-alice') // middleware, never rendered
    req.render()
    expect(useSession().store.user()).toBe('alice') // the layout renders it
    useView() // created by the render
    // Known before the render: each store middleware wrote.
    expect(req.reasons).toEqual(['store "phase-session"', 'store "phase-secret"'])
    expect(dehydrateStores()).toEqual({ 'phase-view': { tab: 'home' } })
    // After the request ended (or outside one) the whole registry is serialised, as before.
    req.end()
    expect(Object.keys(dehydrateStores()).sort()).toEqual(['phase-secret', 'phase-session', 'phase-view'])
  })

  it('sendToPage: opts a pre-render store in, with ONLY the listed fields (a token beside them stays on the server)', () => {
    const useAuth = defineStore(
      'phase-auth',
      () => ({ user: signal<string | null>(null), accessToken: signal<string | null>(null) }),
      { sendToPage: ['user'] },
    )
    const useCart = defineStore('phase-cart', () => ({ items: signal<string[]>([]), note: signal('n') }), {
      // A listed name that is not state (a stale list) is skipped.
      sendToPage: ['items', 'gone' as 'items'],
    })
    const req = fakeRequest()
    useAuth().store.user.set('alice')
    useAuth().store.accessToken.set('SECRET')
    req.render()
    useCart().store.items.set(['apple'])
    expect(dehydrateStores()).toEqual({ 'phase-auth': { user: 'alice' }, 'phase-cart': { items: ['apple'] } })
    req.end()
    // Outside a request the field list still applies.
    expect(dehydrateStores()['phase-auth']).toEqual({ user: 'alice' })
  })

  it('dev: a render reading a pre-render store (not sendToPage) warns once, naming the store and the fixes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const useMe = defineStore('phase-me', () => ({ name: signal('bob') }))
    const useOk = defineStore('phase-me-ok', () => ({ name: signal('bob') }), { sendToPage: ['name'] })
    const req = fakeRequest()
    useMe().store.name.set('alice')
    useMe() // middleware using it again: not the render, no warning
    useOk().store.name.set('alice')
    expect(warn).not.toHaveBeenCalled()
    req.render()
    useMe()
    useMe()
    useOk()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('Store "phase-me" was written before the page render')
    expect(String(warn.mock.calls[0]![0])).toContain("sendToPage: ['field']")
    warn.mockRestore()
  })

  it('dev: a shareAcrossRequests store whose setup uses a per-request store warns once (it would keep the first request’s)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const usePerReq = defineStore('phase-per-req', () => ({ v: signal(1) }))
    const useSharedBad = defineStore('phase-shared-bad', () => ({ inner: signal(usePerReq()) }), {
      shareAcrossRequests: true,
    })
    fakeRequest()
    useSharedBad()
    useSharedBad()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('"phase-shared-bad"')
    expect(String(warn.mock.calls[0]![0])).toContain('"phase-per-req"')
    // Outside a request (one registry for all) there is nothing to capture.
    setStoreRegistryProvider(() => undefined)
    const useSharedOk = defineStore('phase-shared-ok', () => ({ inner: signal(usePerReq()) }), {
      shareAcrossRequests: true,
    })
    useSharedOk()
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('a store middleware only WROTE serialises nothing and marks the request per-visitor before the render', () => {
    const useOnlyMw = defineStore('phase-only-mw', () => ({ n: signal(1) }))
    const req = fakeRequest()
    useOnlyMw().store.n.set(2)
    expect(req.reasons).toEqual(['store "phase-only-mw"'])
    req.render()
    expect(dehydrateStores()).toEqual({})
  })

  it('#5031 round 3: a store middleware only CREATED or READ is the render’s: serialised, never marks (probeC3)', () => {
    const useCart = defineStore('phase-read-cart', () => ({ items: signal<string[]>([]) }))
    const req = fakeRequest()
    expect(useCart().store.items()).toEqual([]) // a guard reads it
    req.render()
    useCart().store.items.set(['from-loader']) // the loader fills it
    expect(req.reasons).toEqual([])
    expect(dehydrateStores()).toEqual({ 'phase-read-cart': { items: ['from-loader'] } })
  })

  it('a pre-render write stays denied when the render writes the store again; writing the value it holds is not a write', () => {
    const useTok = defineStore('phase-rewritten', () => ({ user: signal(''), token: signal('') }))
    const useAnon = defineStore('phase-anon', () => ({ user: signal<string | null>(null) }))
    const req = fakeRequest()
    useTok().store.token.set('SECRET')
    useAnon().store.user.set(null) // anonymous: the value it already holds
    req.render()
    useTok().store.user.set('alice')
    expect(req.reasons).toEqual(['store "phase-rewritten"'])
    expect(dehydrateStores()).toEqual({ 'phase-anon': { user: null } })
  })

  it('patch before the render is a write; setting the value a field holds is not', () => {
    const usePatched = defineStore('phase-patched', () => ({ a: signal(1) }))
    const useReset = defineStore('phase-reset', () => ({ a: signal(1) }))
    const req = fakeRequest()
    usePatched().patch({ a: 2 })
    useReset().store.a.set(1) // the value it holds: no change notification
    req.render()
    expect(req.reasons).toEqual(['store "phase-patched"'])
    expect(Object.keys(dehydrateStores())).toEqual(['phase-reset'])
  })

  it('a server with DOM globals: tracking follows the request phase, never typeof document', () => {
    const g2 = globalThis as { document?: unknown }
    const had = 'document' in g2
    const prev = g2.document
    g2.document = {}
    try {
      const usePre = defineStore('phase-dom-pre', () => ({ n: signal(1) }))
      const useCart = defineStore('phase-dom-cart', () => ({ items: signal<string[]>([]) }))
      const req = fakeRequest()
      usePre().store.n.set(5)
      req.render()
      useCart().store.items.set(['apple'])
      expect(dehydrateStores()).toEqual({ 'phase-dom-cart': { items: ['apple'] } })
      expect(req.reasons).toEqual(['store "phase-dom-pre"'])
    } finally {
      if (had) g2.document = prev
      else delete g2.document
    }
  })

  it('a shareAcrossRequests store lives outside the request registry, is never tracked or serialised', () => {
    const useShared = defineStore('phase-shared', () => ({ hits: signal(0) }), { shareAcrossRequests: true })
    const a = fakeRequest()
    useShared().store.hits.set(1)
    a.render()
    expect(useShared().store.hits()).toBe(1)
    expect(a.reasons).toEqual([])
    expect(dehydrateStores()).toEqual({})
    expect(a.registry.has('phase-shared')).toBe(false)
    const b = fakeRequest()
    expect(useShared().store.hits()).toBe(1)
    b.end()
    expect(dehydrateStores()).toEqual({})
  })

  it('on a server with no request renderer loaded (no seam), nothing is tracked', () => {
    const usePlain = defineStore('phase-no-seam', () => ({ n: signal(2) }))
    expect(usePlain().store.n()).toBe(2)
    expect(dehydrateStores()['phase-no-seam']).toEqual({ n: 2 })
  })

  it('defineSchemaStore: sendToPage and shareAcrossRequests behave as on defineStore', () => {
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
    const a = fakeRequest()
    useAuth().set({ user: 'alice', token: 'SECRET' })
    useHits().set({ n: 1 })
    a.render()
    expect(dehydrateStores()).toEqual({ 'phase-schema-auth': { user: 'alice' } })
    expect(a.registry.has('phase-schema-hits')).toBe(false)
    fakeRequest()
    expect(useHits().state).toEqual({ n: 1 })
  })
})
