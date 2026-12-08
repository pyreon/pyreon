// @vitest-environment node
//
// A real node environment: the server renderer and the store meet only through
// `globalThis`, and the package's default happy-dom environment is a browser.
import { describe, expect, it } from 'vitest'

/**
 * `@pyreon/store` asks `@pyreon/runtime-server`'s `__PYREON_REQUEST_REGISTRY__`
 * resolver for the active request's registry on EVERY access, so the order in
 * which the two load does not matter (#5012 review F12, the reviewer's
 * `probeF12.ts`). Before, the store published a setter that the renderer wired
 * only when a request OPENED: a request already in flight when the store first
 * loaded (a lazy route chunk importing it mid-request) shared the process
 * default registry with every other request in that window.
 */
describe('store registry: per request, whatever the load order', () => {
  it('two requests opened BEFORE the store first loads each get their own store', async () => {
    // Vitest isolates each file, so nothing has imported `../index` yet.
    const rs = await import('@pyreon/runtime-server')
    const { signal } = await import('@pyreon/reactivity')
    type UseS = () => { store: { who: { (): string; set(v: string): void } } }
    let useS: UseS | undefined
    let releaseA!: () => void
    const gateA = new Promise<void>((r) => (releaseA = r))
    let bOpened!: () => void
    const opened = new Promise<void>((r) => (bOpened = r))

    const a = rs.runWithRequestContext(async () => {
      await opened
      // The store module evaluates for the first time HERE, mid-request.
      const store = await import('../index')
      useS = store.defineStore('f12', () => ({ who: signal('nobody') })) as unknown as UseS
      useS().store.who.set('alice')
      releaseA()

      return useS().store.who()
    })
    const b = rs.runWithRequestContext(async () => {
      bOpened()
      await gateA
      return useS!().store.who()
    })

    expect(await Promise.all([a, b])).toEqual(['alice', 'nobody'])
    // Outside any request: the process default, untouched by either request.
    expect(useS!().store.who()).toBe('nobody')
  })

  it('a non-function in the slot (a browser element with that id) is ignored, never called (#5067 M2)', async () => {
    const g = globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }
    const prev = g.__PYREON_REQUEST_REGISTRY__
    g.__PYREON_REQUEST_REGISTRY__ = { tagName: 'DIV' }
    try {
      const { getRegistry } = await import('../registry')
      expect(getRegistry()).toBeInstanceOf(Map)
    } finally {
      g.__PYREON_REQUEST_REGISTRY__ = prev
    }
  })

  it('an explicit provider still wins', async () => {
    const { getRegistry, setRegistryProvider } = await import('../registry')
    const mine = new Map<string, unknown>()
    setRegistryProvider(() => mine)
    expect(getRegistry()).toBe(mine)
  })
})
