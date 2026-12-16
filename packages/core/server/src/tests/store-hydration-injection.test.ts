// @vitest-environment node
/**
 * The server half of the transfer channel (`@pyreon/reactivity/internal`'s
 * `_provideTransfer` / `_collectTransfer`), which `@pyreon/store` uses to send
 * its per-request state: `renderPage` writes what the request's producers hold
 * once the render is done.
 *
 * These specs register FAKE producers (no @pyreon/store import — that would be
 * a core→fundamentals layering violation). The store package's own tests
 * (`stream-transfer.ssr.test.ts`) cover the real store in both modes.
 *
 * Bisect anchor: removing the `transferScript` call in render-page.ts makes
 * "writes the producers' state" fail (the script is absent).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _provideTransfer } from '@pyreon/reactivity/internal'
import { createRouter, RouterView } from '@pyreon/router'
import { describe, expect, test } from 'vitest'
import { renderPage } from '../render-page'

function makeRouter(routes: import('@pyreon/router').RouteRecord[], url: string) {
  return createRouter({ routes, mode: 'history', url })
}

/** A page that registers `state` under `key` for its request, as a store does. */
function pageProviding(key: string, state: unknown): ComponentFn {
  return () => {
    _provideTransfer(key, () => () => state)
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
  test("writes the producers' state", async () => {
    const router = makeRouter([{ path: '/', component: pageProviding('store', { cart: { count: 7, label: 'server' } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { cart: { count: 7, label: 'server' } } }])
  })

  test('is written ALONGSIDE the loader-data script', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding('store', { ui: { open: true } }), loader: async () => ({ greeting: 'hello' }) }],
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

  test('writes nothing when every producer has nothing to send', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding('store', undefined) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })

  test('carries the request CSP nonce', async () => {
    const router = makeRouter([{ path: '/', component: pageProviding('store', { a: { b: 1 } }) }], '/')
    const result = await renderPage(() => h(RouterView, null), router as never, '/', { locals: { cspNonce: 'abc' } })
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).toMatch(/^<script nonce="abc">\(self\.__PYREON_TRANSFER__=/)
  })

  test('a producer that throws is left out; the page still renders', async () => {
    const errors: unknown[] = []
    const original = console.error
    console.error = (...args: unknown[]) => void errors.push(args)
    try {
      const Page: ComponentFn = () => {
        _provideTransfer('broken', () => () => {
          throw new Error('boom')
        })
        _provideTransfer('store', () => () => ({ ok: { yes: 1 } }))
        return h('main', null, 'hi')
      }
      const router = makeRouter([{ path: '/', component: Page }], '/')
      const result = await renderPage(() => h(RouterView, null), router as never, '/')
      if (result.kind !== 'html') throw new Error('expected html')
      expect(result.appHtml).toContain('hi')
      expect(queueOf(result.loaderScript)).toEqual([{ k: 'store', v: { ok: { yes: 1 } } }])
      expect(errors.length).toBe(1)
    } finally {
      console.error = original
    }
  })

  test('nothing is written for a chain a guard refused', async () => {
    const router = makeRouter(
      [{ path: '/', component: pageProviding('store', { a: { b: 1 } }), beforeEnter: () => {
        _provideTransfer('store', () => () => ({ fromGuard: { x: 1 } }))
        return false
      } }],
      '/',
    )
    const result = await renderPage(() => h(RouterView, null), router as never, '/')
    if (result.kind !== 'html') throw new Error('expected html')
    expect(result.loaderScript).not.toContain('__PYREON_TRANSFER__')
  })
})
