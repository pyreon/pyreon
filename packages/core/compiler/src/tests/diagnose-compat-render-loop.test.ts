import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a compat component that renders without end (#5249)', () => {
  it('matches the message of a development and of a production build', () => {
    const production = '[Pyreon] Stopped a component after 50 renders in a row.'
    for (const message of [production, `${production} It sets state every time it renders (in its body, a ref or a layout effect), so it never settles.`]) {
      expect(diagnoseError(message)?.fix).toContain('only when the value differs')
    }
  })
})
