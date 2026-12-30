/** Compile-time tests: the props of a server island can be an `interface`. */
import type { ComponentFn } from '@pyreon/core'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { serverIsland } from '../server-island'

interface CartProps {
  userId: string
}

describe('serverIsland', () => {
  it('takes props that are an interface', () => {
    const Cart = serverIsland<CartProps>(() => Promise.resolve({ default: () => null }), { name: 'interface-cart' })

    expectTypeOf(Cart).toEqualTypeOf<ComponentFn<CartProps>>()
    expect(typeof Cart).toBe('function')
    // @ts-expect-error `userId` is a text
    void (() => Cart({ userId: 1 }))
  })
})
