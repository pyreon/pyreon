// @vitest-environment node
//
// #5012 review: on a server, a page serialises only the stores its RENDER
// used, and a render that reads a store touched before it reports the request
// as per-visitor. Driven through the request-phase seam `@pyreon/runtime-server`
// publishes (`__PYREON_REQUEST_PHASE__`), faked here.
import { signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { defineStore, dehydrateStores, setStoreRegistryProvider } from '../index'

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
  it('serialises only what the render used; a render read of a pre-render store is per-visitor', () => {
    const useSession = defineStore('phase-session', () => ({ user: signal<string | null>(null) }))
    const useSecret = defineStore('phase-secret', () => ({ token: signal('t') }))
    const useView = defineStore('phase-view', () => ({ tab: signal('home') }))
    const req = fakeRequest()
    useSession().store.user.set('alice') // middleware
    useSecret().store.token.set('tok-alice') // middleware, never rendered
    req.render()
    useSession() // the layout reads it
    useView() // created by the render
    expect(req.reasons).toEqual(['store "phase-session"'])
    expect(dehydrateStores()).toEqual({ 'phase-session': { user: 'alice' }, 'phase-view': { tab: 'home' } })
    // After the request ended (or outside one) the whole registry is serialised, as before.
    req.end()
    expect(Object.keys(dehydrateStores()).sort()).toEqual(['phase-secret', 'phase-session', 'phase-view'])
  })

  it('a render that used no store serialises nothing', () => {
    const useOnlyMw = defineStore('phase-only-mw', () => ({ n: signal(1) }))
    const req = fakeRequest()
    useOnlyMw()
    req.render()
    expect(dehydrateStores()).toEqual({})
    expect(req.reasons).toEqual([])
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
})
