import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a compat component that renders without end (#5249)', () => {
  it.each([
    '[Pyreon] Stopped a component after 50 renders in a row.',
    '[Pyreon] Stopped <Row> after 50 renders in a row. It sets state every time it renders (in its body, a ref or a layout effect), so it never settles.',
    '[Pyreon] Stopped <Anonymous> after 100 renders in a row.',
  ])('knows the message of a production and of a development build: %s', (message) => {
    expect(diagnoseError(message)?.fix).toContain('only when the value differs')
  })
})
