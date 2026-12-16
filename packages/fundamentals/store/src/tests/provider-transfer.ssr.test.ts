// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { defineStore, setStoreRegistryProvider } from '../index'

/**
 * #5137 with a custom registry: the page writer sends the state of the stores
 * in the map a store access uses, so with `setStoreRegistryProvider` that is
 * the provider's map, not the renderer's request registry (where the stores
 * are not).
 */
describe('store state from a setStoreRegistryProvider map reaches the page', () => {
  const als = new AsyncLocalStorage<Map<string, unknown>>()
  setStoreRegistryProvider(() => als.getStore())

  const useCart = defineStore('cart-provider', () => ({ count: signal(0) }))
  const Page: ComponentFn = () => {
    useCart().store.count.set(7)
    return h('p', null, 'page')
  }
  const TEMPLATE =
    '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
    '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

  it.each(['string', 'stream'] as const)('%s', async (mode) => {
    const handler = createHandler({
      App: () => h(RouterView, null),
      routes: [{ path: '/', component: Page }],
      mode,
      template: TEMPLATE,
      clientEntry: false,
    })
    const mine = new Map<string, unknown>()
    const html = await als.run(mine, async () => (await handler(new Request('http://x/'))).text())
    expect(mine.has('cart-provider')).toBe(true)
    expect(html).toContain('{"k":"store","v":{"cart-provider":{"count":7}}}')
  })
})
