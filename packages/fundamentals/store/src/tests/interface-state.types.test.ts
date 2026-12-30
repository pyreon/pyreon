/** Compile-time tests: what the setup of a store returns can be an `interface`. */
import { type Signal, signal } from '@pyreon/reactivity'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { defineStore } from '../index'

interface Counter {
  count: Signal<number>
  add: () => void
}

describe('defineStore', () => {
  it('takes a setup that returns an interface', () => {
    const useCounter = defineStore('interface-counter', (): Counter => {
      const count = signal(0)

      return { count, add: () => count.update((n) => n + 1) }
    })
    const { store } = useCounter()
    store.add()

    expect(store.count()).toBe(1)
    expectTypeOf(store.count).toEqualTypeOf<Signal<number>>()
    // @ts-expect-error the store has no `total`
    void store.total
    // @ts-expect-error a number is no state
    void (() => defineStore('x', () => 1))
  })
})
