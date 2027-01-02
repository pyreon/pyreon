// The router's message about a `serverLoader` in the browser (`match.ts` in @pyreon/router). Fed the exact text.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a `serverLoader` in the browser', () => {
  it.each(['/orders', '/data/missing'])('names the route %s, and both ways to load its data', (path) => {
    const d = diagnoseError(
      `[Pyreon Router] The \`serverLoader\` of "${path}" does not run in the browser, so a click opens the page without it. ` +
        'Write `loader`. With zero, export `serverLoader` from a `.server.ts` file next to the page.',
    )
    expect(d?.cause).toContain(`\`${path}\``)
    expect(d?.fix).toContain('Write `loader`')
    expect(d?.fixCode).toContain('orders.server.ts')
  })

  it('does not match another message about a server loader', () => {
    expect(diagnoseError('The serverLoader of "/orders" failed')?.cause ?? '').not.toContain('nothing to run')
  })
})
