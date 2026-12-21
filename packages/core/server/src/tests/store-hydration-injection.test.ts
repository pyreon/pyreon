// @vitest-environment node
/**
 * The server half of the transfer channel: `renderPage` writes the state of
 * the request's stores once the render is done. The writer walks the
 * request's store registry itself, reading each entry through a structural
 * contract (a `state` snapshot and the `ssr` option under
 * `Symbol.for('pyreon.ssr')`), so `@pyreon/store` ships none of this.
 *
 * These specs put FAKE entries into the registry (no @pyreon/store import —
 * that would be a core→fundamentals layering violation). The store package's
 * own tests (`stream-transfer.ssr.test.ts`) cover the real store in both modes.
 *
 * Bisect anchor: removing the transfer writer call in render-page.ts makes
 * "writes the state of the request's stores" fail (the script is absent).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { createRouter, RouterView } from '@pyreon/router'
import { describe, expect, test, vi } from 'vitest'
import { renderPage } from '../render-page'

function makeRouter(routes: import('@pyreon/router').RouteRecord[], url: string) {
  return createRouter({ routes, mode: 'history', url })
}

const SSR = Symbol.for('pyreon.ssr')

/** The active request's store registry. */
function storeRegistry(): Map<string, unknown> {
  const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: (n: string) => Map<string, unknown> | undefined })
    .__PYREON_REQUEST_REGISTRY__

  return resolve!('store')!
}

/** Put one entry per store into the request's registry, as `@pyreon/store` does (`'legacy'`: an older store, no `ssr` key). */
function putStores(stores: Record<string, Record<string, unknown>>, ssr: boolean | 'legacy' = true): void {
  for (const [id, state] of Object.entries(stores)) {
    storeRegistry().set(id, ssr === 'legacy' ? { state } : { state, [SSR]: ssr })
  }
}

/** A page whose render fills the request's stores with `stores`. */
function pageProviding(stores: Record<string, Record<string, unknown>>, ssr: boolean | 'legacy' = true): ComponentFn {
  return () => {
    putStores(stores, ssr)
    return h('main', { id: 'page' }, 'hi')
  }
}

/** Run the transfer scripts the way the browser would; the queue they build. */
function queueOf(scripts: string): Array<{ k: string; v: unknown }> {
  const self: Record<string, unknown> = {}
  for (const m of scripts.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!m[1]!.includes('__PYREON_TRANSFER__')) continue
    new Function('self', 'document', m[1]!)(self, { currentScript: null })
  }

  return (self.__PYREON_TRANSFER__ as Array<{ k: string; v: unknown }>) ?? []
}

describe('renderPage — the transfer script (server → browser state)', () => {
  test("writes the state of the request's stores", async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 7, label: 'server' } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { cart: { count: 7, label: 'server' } } }])
  })

  test('is written ALONGSIDE the loader-data script', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding({ ui: { open: true } }), loader: async () => ({ greeting: 'hello' }) }],
      '/',
    )
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toContain('window.__PYREON_LOADER_DATA__=')
    expect(result.loaderScript).toContain('__PYREON_TRANSFER__')
  })

  test('writes nothing when no producer is registered (an app without stores)', async () => {
    const router = makeRouter([{ path: '/', component: () => h('main', null, 'hi') }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toBe('')
  })

  test('writes nothing when no store has a field to send', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ empty: {} }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })

  test('carries the request CSP nonce', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding({ a: { b: 1 } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/', { locals: { cspNonce: 'abc' } })
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toMatch(/^<script nonce="abc">\(self\.__PYREON_TRANSFER__=/)
  })

  test('a store whose state cannot be read is reported and left out; the page still renders', async () => {
    const errors: unknown[] = []
    const original = console.error
    console.error = (...args: unknown[]) => void errors.push(args)
    try {
      const Page: ComponentFn = () => {
        storeRegistry().set('broken', {
          get state(): Record<string, unknown> {
            throw new Error('boom')
          },
          [SSR]: true,
        })
        putStores({ ok: { yes: 1 } })
        return h('main', null, 'hi')
      }
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.appHtml).toContain('hi')
      expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { ok: { yes: 1 } } }])
      expect(errors.length).toBe(1)
      expect(String((errors[0] as unknown[])[0])).toContain('Store "broken"')
    } finally {
      console.error = original
    }
  })

  test('an `ssr: false` store is never written', async () => {
    const Page: ComponentFn = () => {
      putStores({ session: { token: 's3cret' } }, false)
      putStores({ cart: { count: 1 } })
      return h('main', null, 'hi')
    }
    const router = makeRouter([{ path: '/', component: Page }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { cart: { count: 1 } } }])
    expect(result.loaderScript).not.toContain('s3cret')
  })

  test('nothing is written for a chain a guard refused', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding({ a: { b: 1 } }), beforeEnter: () => {
        putStores({ fromGuard: { x: 1 } })
        return false
      } }],
      '/',
    )
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })
})

describe('mixed versions: an @pyreon/store from before the transfer channel', () => {
  const g = globalThis as { __PYREON_DEHYDRATE_STORES__?: unknown }

  /** Act as an old store: the bridge it registers; its registry entries carry no `ssr` key. */
  function withOldStore<T>(state: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
    const previous = g.__PYREON_DEHYDRATE_STORES__
    g.__PYREON_DEHYDRATE_STORES__ = () => state
    return run().finally(() => {
      g.__PYREON_DEHYDRATE_STORES__ = previous
    })
  }

  test('its state is written the old way, which its client reads', async () => {
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toContain('window.__PYREON_STORE_STATE__={"cart":{"count":4}}')
      expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
    })
  })

  test('nothing is written the old way when the stores follow the contract (the current store)', async () => {
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }) }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).not.toContain('__PYREON_STORE_STATE__')
      expect(result.loaderScript).toContain('__PYREON_TRANSFER__')
    })
  })

  test('an old snapshot that is not JSON-serializable is left out, with one error saying so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await withOldStore({ cart: { count: 4n } }, async () => {
        const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
        const result = await renderPage(() => h(RouterView, null), router as never, '/')
        if (result.kind !== 'html') throw new Error('expected html')
        expect(result.loaderScript).toBe('')
      })
      expect(error).toHaveBeenCalledTimes(1)
      expect(String(error.mock.calls[0]?.[0])).toContain('The "store" state was left out of the page: it is not JSON-serializable.')
    } finally {
      error.mockRestore()
    }
  })

  test('old-style entries without the old bridge write nothing', async () => {
    const previous = g.__PYREON_DEHYDRATE_STORES__
    g.__PYREON_DEHYDRATE_STORES__ = undefined
    try {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    } finally {
      g.__PYREON_DEHYDRATE_STORES__ = previous
    }
  })

  test('an empty old snapshot, or a request without stores, writes nothing', async () => {
    await withOldStore({}, async () => {
      const router = makeRouter([{ path: '/', component: pageProviding({ cart: { count: 4 } }, 'legacy') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    })
    await withOldStore({ cart: { count: 4 } }, async () => {
      const router = makeRouter([{ path: '/', component: () => h('main', null, 'hi') }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.loaderScript).toBe('')
    })
  })
})
