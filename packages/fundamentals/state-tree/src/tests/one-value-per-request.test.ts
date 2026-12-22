// @vitest-environment node
import { computed } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { model, setHookRegistryProvider } from '../model'

const Cart = model({ state: { owner: '' } }).actions((self) => ({ claim: (user: string) => self.owner.set(user) }))
const useCart = Cart.asHook('cart-per-request')
const owner = computed(() => useCart().owner())

const visit = (user: string): string => {
  useCart().claim(user)
  return owner()
}

it('a module-level computed over a hook has one value per request', async () => {
  for (const user of ['anna', 'ben']) expect(await runWithRequestContext(async () => visit(user))).toBe(user)
})

it('and one per scope of a registry the application sets', () => {
  let map = new Map<string, unknown>()
  setHookRegistryProvider(() => map)
  for (const user of ['anna', 'ben']) {
    map = new Map()
    expect(visit(user)).toBe(user)
  }
  setHookRegistryProvider(() => undefined)
})
