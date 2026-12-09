import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

// The router's dev warnings for a guard or route middleware that throws on the
// initial navigation (the REAL runtime text, `${what}` filled in). On the
// server a throw fails closed (#5102); on the client it cancels.
describe('diagnoseError — a guard that throws on the initial navigation', () => {
  it('explains the server warning: fail closed, decide with isServer', () => {
    for (const what of ['Navigation guard', 'Route middleware']) {
      const d = diagnoseError(
        `[Pyreon Router] ${what} threw during SSR on the initial navigation — the route is not rendered and the request fails with this error. A guard that can only decide in the browser must return a value on the server itself (\`isServer\` from @pyreon/reactivity): Error: auth service down`,
      )
      expect(d?.cause).toContain(`A ${what.toLowerCase()} threw while the server evaluated`)
      expect(d?.cause).toContain('fails closed')
      expect(d?.fix).toContain('isServer')
    }
  })

  it('explains the client warning: the deep link was cancelled', () => {
    const d = diagnoseError(
      '[Pyreon Router] Navigation guard threw on the initial navigation — navigation cancelled: Error: x',
    )
    expect(d?.cause).toContain('A navigation guard threw on the client')
  })
})
