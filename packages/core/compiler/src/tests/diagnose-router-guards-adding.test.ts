import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

// The real text of the router's error (`eachOnce` in @pyreon/router).
const ERROR =
  '[Pyreon] The navigation was cancelled: its guards or blockers keep adding more of them. Register each one once, not inside another one.'

describe('diagnoseError: guards that keep adding more', () => {
  it('explains the error, alone and inside the line that reports it', () => {
    for (const text of [
      ERROR,
      `[Pyreon Router] A navigation guard or route middleware threw on the navigation to "/account", so the navigation was cancelled. Error: ${ERROR}`,
      `[Pyreon Router] Navigation guard threw during SSR on the initial navigation — the route is not rendered and the request fails with this error. Error: ${ERROR}`,
    ]) {
      const d = diagnoseError(text)
      expect(d?.cause).toContain('kept adding more of them')
      expect(d?.fix).toContain('Register each guard once')
    }
  })

  it('leaves other guard errors to their own entries', () => {
    const d = diagnoseError(
      '[Pyreon Router] A navigation guard or route middleware threw on the navigation to "/account", so the navigation was cancelled. Error: offline',
    )
    expect(d?.cause).toContain('threw on the client navigation to /account')
  })
})
