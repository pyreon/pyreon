import { useRequestLocals as fromServer } from '@pyreon/server'
import { useRequestLocals } from '@pyreon/server/client'
import { expect, expectTypeOf, it } from 'vitest'

declare module '@pyreon/server' {
  interface RequestLocals {
    /** What an app adds once, for both imports. */
    clientEntryProbe?: { email: string }
  }
}

it('useRequestLocals from the client entry is the same hook, with the keys an app declares', () => {
  expect(useRequestLocals).toBe(fromServer)
  expectTypeOf(useRequestLocals).returns.toHaveProperty('clientEntryProbe').toEqualTypeOf<{ email: string } | undefined>()
})
