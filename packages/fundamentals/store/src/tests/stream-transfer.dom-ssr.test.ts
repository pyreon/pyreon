// @vitest-environment happy-dom
/**
 * #5137 review: a server whose global scope has a `document` (a happy-dom
 * test suite rendering on the server, a server that polyfills `document` for
 * a library) still renders requests, so it must still send store state. The
 * transfer channel used to gate on `isServer` (no `document`) and wrote
 * nothing there, silently; the condition is "a request is active".
 */
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { afterEach, describe, expect, it } from 'vitest'
import { defineStore, resetAllStores } from '../index'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

const useCart = defineStore('dom-cart', () => ({ count: signal(0) }))

afterEach(() => resetAllStores())

const tick = (ms = 5) => new Promise<void>((r) => setTimeout(r, ms))

describe('store state is sent by a server that has a document', () => {
  it.each(['string', 'stream'] as const)('%s', async (mode) => {
    expect(typeof document).toBe('object')
    async function Late() {
      await tick(10)
      useCart().store.count.set(2)
      return h('p', null, 'late')
    }
    const Page: ComponentFn = () => {
      useCart().store.count.set(1)
      return h('div', null, h(Suspense, { fallback: 'x' }, h(Late as unknown as ComponentFn, null)))
    }
    const handler = createHandler({
      App: () => h(RouterView, null),
      routes: [{ path: '/', component: Page }],
      mode,
      template: TEMPLATE,
      clientEntry: false,
    })
    const html = await (await handler(new Request('http://x/'))).text()
    expect(html).toContain('__PYREON_TRANSFER__')
    expect(html).toContain('{"k":"store","v":{"dom-cart":{"count":')
  })
})
