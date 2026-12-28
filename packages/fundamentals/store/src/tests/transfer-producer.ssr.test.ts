// @vitest-environment node
/**
 * What `@pyreon/store` hands the page writer (`_provideTransfer('store', …)`):
 * the registry of the active scope, asked for when the writer runs, and never
 * the process default.
 *
 * It registers once, when the module loads, not when a request first uses a
 * store: with `setStoreRegistryProvider` a store can be created in the app's
 * own map before the page's render frame exists, and a producer registered on
 * the frame that created it would never be asked by the page's writer.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _transferProducers } from '@pyreon/reactivity/internal'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { afterEach, describe, expect, it } from 'vitest'
import { defineStore, resetAllStores, setStoreRegistryProvider } from '../index'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const useCart = defineStore('producer-cart', () => ({ count: signal(0) }))
const produce = () => _transferProducers().get('store')!({ complete: true, loaderData: null })

afterEach(() => {
  setStoreRegistryProvider(() => undefined)
  resetAllStores()
})

describe('the store producer', () => {
  it.each(['string', 'stream'] as const)('%s: a store middleware created in the app\'s own map, before the render', async (mode) => {
    const als = new AsyncLocalStorage<Map<string, unknown>>()
    setStoreRegistryProvider(() => als.getStore())
    // The page itself never touches the store.
    const Page: ComponentFn = () => h('p', null, 'page')
    const handler = createHandler({
      App: () => h(RouterView, null),
      routes: [{ path: '/', component: Page }],
      mode,
      template: TEMPLATE,
      clientEntry: false,
      middleware: [() => void useCart().store.count.set(5)],
    })
    const html = await als.run(new Map(), async () => (await handler(new Request('http://x/'))).text())
    expect(html).toContain('{"k":"store","v":{"producer-cart":{"count":5}}}')
  })

  it('outside a request it has nothing, though the process default holds a store', () => {
    useCart().store.count.set(1)
    expect(produce()).toBeUndefined()
  })
})
