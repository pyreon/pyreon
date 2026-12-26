import { type EffectScope, effectScope, setCurrentScope } from '@pyreon/reactivity'
import { afterEach, beforeEach } from 'vitest'

/** The address follows at the end of the tick. */
export const tick = (): Promise<void> => Promise.resolve()

/** Let a navigation run to its end. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Every test makes its cells in a scope of its own, as a component does: a
 * cell made outside of one lives on and follows every later test's address.
 */
export function ownScope(): void {
  let scope: EffectScope
  beforeEach(() => {
    scope = effectScope()
    setCurrentScope(scope)
  })
  afterEach(() => {
    setCurrentScope(null)
    scope.dispose()
  })
}
