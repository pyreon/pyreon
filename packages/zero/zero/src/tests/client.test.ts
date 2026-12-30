/**
 * @vitest-environment happy-dom
 *
 * Regression coverage for `@pyreon/zero/client` startClient:
 *   1. Loader data embedded by the SSR server in `window.__PYREON_LOADER_DATA__`
 *      is hydrated into the router BEFORE the first render — otherwise
 *      `useLoaderData()()` reads undefined on direct URL navigation and the
 *      page shows the fallback indefinitely.
 *   2. On SPA cold start (no SSR loader data), startClient triggers the
 *      router's loader pipeline for the current path so loaders run.
 *
 * Bisect-verified: revert the `hydrateLoaderData` call → "hydrates SSR loader
 * data" fails. Revert the `router.replace(currentPath)` cold-start call →
 * "kicks off loaders on SPA cold start" fails.
 */

import { query } from '@pyreon/test-utils'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const replaceMock = vi.fn(() => Promise.resolve())
const currentRouteMock = vi.fn(() => ({ path: '/users/42' }))
const currentPathMock = vi.fn(() => '/users/42')
const routerStub = {
  replace: replaceMock,
  currentRoute: currentRouteMock,
  // `_currentPath` is the router's internal base-stripped path+search signal.
  // startClient uses this when present (W13 from #960) to preserve query
  // strings on SPA cold-start without double-prepending the base prefix.
  _currentPath: Object.assign(currentPathMock, { peek: () => '/users/42' }),
  // The SSR path waits for the matched chain and its data before it mounts
  // (`_beforeHydration`).
  preloadComponents: vi.fn(() => Promise.resolve(true)),
  _loadFirst: vi.fn(() => Promise.resolve()),
  _initialGate: { peek: () => false },
  _initialError: { peek: () => null },
  _busy: () => 0,
  // The islands-only navigation guard (#4371) is registered on every start.
  beforeEach: vi.fn(() => () => {}),
}
const hydrateLoaderDataMock = vi.fn()

vi.mock('../app', () => ({
  createApp: () => ({
    App: (() => h('span', null, 'app')) as ComponentFn,
    router: routerStub,
  }),
}))

vi.mock('@pyreon/router', async () => {
  const actual = await vi.importActual<typeof import('@pyreon/router')>(
    '@pyreon/router',
  )
  return {
    ...actual,
    hydrateLoaderData: hydrateLoaderDataMock,
  }
})

vi.mock('@pyreon/runtime-dom', async () => {
  const actual = await vi.importActual<typeof import('@pyreon/runtime-dom')>('@pyreon/runtime-dom')

  return { hydrateRoot: vi.fn(() => () => {}), mount: vi.fn(actual.mount) }
})

const route: RouteRecord = {
  path: '/users/:id',
  component: (() => null) as ComponentFn,
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'
  delete (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
  replaceMock.mockClear()
  hydrateLoaderDataMock.mockClear()
  currentPathMock.mockClear()
  // The current mock returns '/users/42' from _currentPath; just rebind
  // for clarity in case a later test wants to override.
  currentPathMock.mockReturnValue('/users/42')
})

afterEach(() => {
  document.body.innerHTML = ''
  delete (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
})

describe('startClient — loader integration', () => {
  it('hydrates SSR loader data from window.__PYREON_LOADER_DATA__', async () => {
    const { startClient } = await import('../client')
    const ssrData = { '/users/:id': { userId: '42', name: 'User 42' } }
    ;(window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__ =
      ssrData

    startClient({ routes: [route] })

    expect(hydrateLoaderDataMock).toHaveBeenCalledTimes(1)
    expect(hydrateLoaderDataMock.mock.calls[0]?.[1]).toBe(ssrData)
    // No SPA cold-start router.replace — SSR data path skips it
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('kicks off loaders on SPA cold start (no SSR loader data)', async () => {
    const { startClient } = await import('../client')

    startClient({ routes: [route] })

    expect(hydrateLoaderDataMock).not.toHaveBeenCalled()
    expect(replaceMock).toHaveBeenCalledTimes(1)
    expect(replaceMock.mock.calls[0]?.[0]).toBe('/users/42')
  })

  it('throws when #app container is missing', async () => {
    const { startClient } = await import('../client')
    document.body.innerHTML = ''
    expect(() => startClient({ routes: [route] })).toThrow(
      /Missing #app container/,
    )
  })
})

describe('startClient — hydration barrier', () => {
  it('marks the container hydrated AFTER mount/hydrate returns', async () => {
    const { startClient } = await import('../client')
    const container = query<HTMLElement>(document, '#app')

    // Absent before: its presence is the signal, so it must not be pre-set.
    expect(container.hasAttribute('data-pyreon-hydrated')).toBe(false)

    startClient({ routes: [route] })

    expect(container.hasAttribute('data-pyreon-hydrated')).toBe(true)
  })

  it('marks it on the SSR/hydrate path too, not only the mount path', async () => {
    const { startClient } = await import('../client')
    const container = query<HTMLElement>(document, '#app')
    // Real SSR content — takes the hydrateRoot branch rather than mount().
    container.innerHTML = '<span>server</span>'

    startClient({ routes: [route] })

    // AWAITED, not asserted synchronously. On the SSR path the mount is gated
    // behind route pre-resolution (`router.preloadComponents(...).then(hydrateOrMount)`),
    // so the flag lands a microtask later — which is precisely the window this
    // flag exists to let callers wait out. Asserting it synchronously would be
    // asserting that hydration is synchronous, which is the opposite of the
    // contract.
    await vi.waitFor(() => {
      expect(container.hasAttribute('data-pyreon-hydrated')).toBe(true)
    })
  })
})

describe('startClient — __ZERO_HYDRATE__ false (SPA-everywhere build)', () => {
  const g = globalThis as { __ZERO_HYDRATE__?: boolean }
  afterEach(() => {
    delete g.__ZERO_HYDRATE__
  })

  it('mounts, never hydrates, and clears stray markup instead of duplicating it', async () => {
    const dom = await import('@pyreon/runtime-dom')
    const hydrate = vi.mocked(dom.hydrateRoot)
    const mountFn = vi.mocked(dom.mount)
    hydrate.mockClear()
    mountFn.mockClear()
    g.__ZERO_HYDRATE__ = false
    const { startClient } = await import('../client')
    const container = query<HTMLElement>(document, '#app')
    container.innerHTML = '<span>stale shell</span>'
    startClient({ routes: [route] })
    await vi.waitFor(() => expect(mountFn).toHaveBeenCalledTimes(1))
    expect(hydrate).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('stale shell')
  })
})
