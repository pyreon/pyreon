/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActiveRouter } from '@pyreon/router'

// The route's JS chunk is warmed through the router's REAL lazy loader
// (`router.preloadComponents(path)`) — the Vite-resolved
// `import()` inside the matched route record — NOT a `<link rel="modulepreload">`
// whose href is the route path (an SSR HTML URL → strict-MIME "Failed to load
// module script" on every hovered link). Drive it through the active router.

const preloadComponents = vi.fn<(...args: unknown[]) => Promise<boolean>>().mockResolvedValue(true)
const fakeRouter = { preloadComponents } as unknown as Parameters<typeof setActiveRouter>[0]

describe('prefetchRoute — warms the chunk via router.preloadComponents, never modulepreload', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
    preloadComponents.mockClear().mockResolvedValue(true)
    setActiveRouter(fakeRouter)
  })
  afterEach(() => {
    document.head.innerHTML = ''
    setActiveRouter(null)
  })

  it('calls router.preloadComponents(path) — code only, no loaders', async () => {
    const { prefetchRoute } = await import('../link')
    prefetchRoute('/threats/detections')
    expect(preloadComponents).toHaveBeenCalledTimes(1)
    expect(preloadComponents).toHaveBeenCalledWith('/threats/detections')
  })

  it('injects NO document prefetch and NO modulepreload link', async () => {
    // A `<link rel="prefetch" as="document">` is a credentialed GET of the
    // page: the server runs the route's middleware, guards and loaders for a
    // page the visitor may never open. A prefetch never runs a loader on its
    // own authority, so the hover warms code only.
    const { prefetchRoute } = await import('../link')
    prefetchRoute('/reports')
    expect(document.head.querySelectorAll('link').length).toBe(0)
  })

  it('keeps no module-level cache: a repeat asks the router again (its component cache answers)', async () => {
    const { prefetchRoute } = await import('../link')
    prefetchRoute('/dedup')
    prefetchRoute('/dedup')
    expect(preloadComponents).toHaveBeenCalledTimes(2)
  })

  it('asks the URL guard: a refused URL is not prefetched', async () => {
    const { prefetchRoute } = await import('../link')
    prefetchRoute('javascript:void 0')
    expect(document.head.querySelector('link')).toBeNull()
    expect(preloadComponents).not.toHaveBeenCalled()
  })

  it('swallows a rejected preload (best-effort — never surfaces to the user)', async () => {
    preloadComponents.mockRejectedValueOnce(new Error('chunk import failed'))
    const { prefetchRoute } = await import('../link')
    expect(() => prefetchRoute('/flaky')).not.toThrow()
    await Promise.resolve()
  })

  it('no active router → nothing happens, no throw (null-router guard)', async () => {
    // Regression for the `?.catch` fix: with no router, `router?.preloadComponents(...)`
    // short-circuits to undefined; a bare `.catch` on it would throw.
    setActiveRouter(null)
    const { prefetchRoute } = await import('../link')
    expect(() => prefetchRoute('/no-router')).not.toThrow()
    expect(document.head.querySelectorAll('link').length).toBe(0)
    expect(preloadComponents).not.toHaveBeenCalled()
  })
})
