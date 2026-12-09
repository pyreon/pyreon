import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: effect created after its server request ended (#5012)', () => {
  it('matches the runtime-server dev warning and points at holdUntilBodyEnds', () => {
    const d = diagnoseError(
      '[Pyreon] An effect() or computed() was created after its server request ended (in a timer, an un-awaited promise, or a response body read after the handler returned).',
    )
    expect(d).not.toBeNull()
    expect(d!.fix).toContain('holdUntilBodyEnds')
  })
})
