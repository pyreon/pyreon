// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks'
import { computed, signal } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { afterAll, describe, expect, it } from 'vitest'
import { defineStore, setStoreRegistryProvider } from '../index'

/** A module-level `computed` over a store has one value per request. */
const useCart = defineStore('cart-per-request', () => ({ owner: signal('') }))
const owner = computed(() => useCart().store.owner())
const label = computed(() => `cart of ${owner()}`)

const visit = (user: string): string => {
  useCart().store.owner.set(user)
  return label()
}

describe('a module-level computed over a store', () => {
  it('per request of the renderer', async () => {
    for (const user of ['anna', 'ben']) {
      expect(await runWithRequestContext(async () => visit(user))).toBe(`cart of ${user}`)
    }
  })

  describe('with a registry of the application', () => {
    const als = new AsyncLocalStorage<Map<string, unknown>>()
    afterAll(() => setStoreRegistryProvider(() => undefined))

    it.each([false, true])('per scope of the application (inside a request of the renderer: %s)', async (inside) => {
      setStoreRegistryProvider(() => als.getStore())
      for (const user of ['anna', 'ben']) {
        const run = () => als.run(new Map(), () => visit(user))
        expect(inside ? await runWithRequestContext(async () => run()) : run()).toBe(`cart of ${user}`)
      }
    })
  })
})
