import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnoseError: an error handler that threw on the server', () => {
  it('names setErrorHandler, and leads to registerErrorHandler', () => {
    // The real text of the console line in @pyreon/runtime-server.
    const d = diagnoseError('[Pyreon SSR] An error handler threw: Error: offline')
    expect(d?.cause).toContain('the handler given to `setErrorHandler` threw')
    expect(d?.fix).toContain('registerErrorHandler')
  })
})
