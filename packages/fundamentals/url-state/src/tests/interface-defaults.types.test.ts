/** Compile-time tests: the defaults of several parameters can be an `interface`. */
import { describe, expectTypeOf, it } from 'vitest'
import { useUrlState } from '../use-url-state'

interface Filters {
  q: string
  page: number
}

describe('useUrlState with an object of defaults', () => {
  it('takes an interface, and each cell has its type', () => {
    const cells = (defaults: Filters) => useUrlState(defaults)

    expectTypeOf<ReturnType<ReturnType<typeof cells>['page']>>().toEqualTypeOf<number>()
    // @ts-expect-error a function is no object of defaults
    void (() => useUrlState((raw: Record<string, string>) => raw))
  })
})
