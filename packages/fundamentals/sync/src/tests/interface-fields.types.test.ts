/** Compile-time tests: the fields of a synced store can be an `interface`. */
import { describe, expectTypeOf, it } from 'vitest'
import type { SyncedSignal } from '../synced-signal'
import { syncedStore } from '../synced-store'

interface Board {
  title: string
  done: boolean
}

describe('syncedStore', () => {
  it('takes an interface, and each field has its type', () => {
    const make = (initial: Board, options: Parameters<typeof syncedStore>[1]) => syncedStore(initial, options)

    expectTypeOf<ReturnType<typeof make>['title']>().toEqualTypeOf<SyncedSignal<string>>()
    // @ts-expect-error a text has no fields
    void ((options: Parameters<typeof syncedStore>[1]) => syncedStore('x', options))
  })
})
