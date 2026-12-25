/**
 * `tsc` fails on this file when the declaration has other names or types than
 * the argument of `hydrateIslandsAuto()`. That an app gets it through the package
 * name is checked by `scripts/check-declarations.ts`.
 */
import type * as registry from 'virtual:pyreon/islands-registry'
import { describe, expectTypeOf, it } from 'vitest'
import type { AutoIslandRegistry, hydrateIslandsAuto } from '../client'

describe('types/islands-registry.d.ts', () => {
  it('types the virtual module as the argument of hydrateIslandsAuto()', () => {
    expectTypeOf<typeof registry>().toExtend<NonNullable<Parameters<typeof hydrateIslandsAuto>[0]>>()
    expectTypeOf<keyof typeof registry>().toEqualTypeOf<keyof AutoIslandRegistry>()
  })

  it('has real types, not any', () => {
    expectTypeOf<(typeof registry)['__pyreonIslandsEnabled']>().toEqualTypeOf<boolean>()
    expectTypeOf<(typeof registry)['__pyreonIslandRegistry']>().toEqualTypeOf<AutoIslandRegistry['__pyreonIslandRegistry']>()
  })
})
