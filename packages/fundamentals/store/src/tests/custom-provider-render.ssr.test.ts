// @vitest-environment node
//
// A real node environment: the server renderer and the store meet only through
// `globalThis`, and the package's default happy-dom environment is a browser.
import { AsyncLocalStorage } from 'node:async_hooks'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { defineStore, setStoreRegistryProvider } from '../index'

/**
 * #5047 — a provider installed with `setStoreRegistryProvider` before the first
 * render is the registry stores land in when rendering through
 * `@pyreon/runtime-server`. Before #5067 the renderer's auto-wire replaced it
 * at the first render with its own AsyncLocalStorage, so the app's map was
 * never used and nothing said so.
 */
describe('setStoreRegistryProvider with @pyreon/runtime-server rendering', () => {
  const als = new AsyncLocalStorage<Map<string, unknown>>()
  // Installed before anything renders, as an app does at startup.
  setStoreRegistryProvider(() => als.getStore())

  const useCart = defineStore('cart-5047', () => ({ items: signal<string[]>([]) }))

  /** The registry the renderer would have used for this request. */
  function rendererRegistry(): Map<string, unknown> | undefined {
    const resolve = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__
    return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)('store') : undefined
  }

  function render(item: string): Promise<{ html: string; renderer: Map<string, unknown> | undefined }> {
    let renderer: Map<string, unknown> | undefined
    function Cart() {
      const cart = useCart()
      cart.store.items.set([...cart.store.items(), item])
      renderer = rendererRegistry()

      return h('p', null, () => cart.store.items().join(','))
    }

    return renderToString(h(Cart, null)).then((html) => ({ html, renderer }))
  }

  it('stores land in the map the custom provider returns, not in the renderer’s', async () => {
    const mine = new Map<string, unknown>()
    const { html, renderer } = await als.run(mine, () => render('apple'))
    expect(html).toContain('apple')
    expect(mine.has('cart-5047')).toBe(true)
    // The renderer did open its own request registry; the store is not in it.
    expect(renderer).toBeInstanceOf(Map)
    expect(renderer).not.toBe(mine)
    expect(renderer?.has('cart-5047')).toBe(false)
  })

  it('two requests with their own maps do not share store state', async () => {
    const a = new Map<string, unknown>()
    const b = new Map<string, unknown>()
    const [ra, rb] = await Promise.all([als.run(a, () => render('a1')), als.run(b, () => render('b1'))])
    expect(ra.html).toContain('a1')
    expect(ra.html).not.toContain('b1')
    expect(rb.html).toContain('b1')
    expect(rb.html).not.toContain('a1')
    expect(a.get('cart-5047')).not.toBe(b.get('cart-5047'))
  })

  it('where the provider has no scope (undefined), a render still gets the renderer’s per-request registry', async () => {
    const first = await render('x')
    const second = await render('y')
    // Each render saw only its own item: no state shared through a process map.
    expect(first.html).toContain('<p>x</p>')
    expect(second.html).toContain('<p>y</p>')
    expect(first.renderer).not.toBe(second.renderer)
    // Outside any render: the process default, untouched by both requests.
    expect(useCart().store.items()).toEqual([])
  })
})
