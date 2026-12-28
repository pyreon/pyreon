import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnoseError: an async part of a page that failed', () => {
  it('says why the render did not end with this error', () => {
    // The real text of the console line in @pyreon/runtime-server.
    const d = diagnoseError('[Pyreon SSR] An async part of the page failed: Error: offline')
    expect(d?.cause).toContain('the render did not end with this error')
    expect(d?.fix).toContain('ErrorBoundary')
  })

  it('leaves the error that a fallback gets to its own entry', () => {
    const d = diagnoseError('This part of the page failed to render on the server')
    expect(d?.cause).toContain('The fallback receives this generic error')
  })
})
