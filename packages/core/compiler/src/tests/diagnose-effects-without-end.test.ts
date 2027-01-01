import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: effects of the layer for Solid that start each other', () => {
  it('matches the message, and names createMemo and untrack', () => {
    const message =
      '[Pyreon] Effects keep starting each other. Look for one that sets a signal which it reads itself, and set it only when the value is another one.'
    const found = diagnoseError(`Error: ${message}`)
    expect(found?.cause).toContain('100,000')
    expect(found?.fix).toContain('`createMemo`')
    expect(found?.fixCode).toContain('untrack(count)')
  })
})
