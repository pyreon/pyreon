// #5185: the two messages a server-rendered <ErrorBoundary> fallback produces.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: an <ErrorBoundary> fallback rendered on the server', () => {
  it('explains the dev console line the server logs', () => {
    const d = diagnoseError(
      "[Pyreon SSR] <ErrorBoundary> caught an error; its fallback was rendered in its place: Error: Cannot read properties of undefined (reading 'name')",
    )
    expect(d?.cause).toContain('on the server')
    expect(d?.cause).toContain('registerErrorHandler')
    expect(d?.fixCode).toContain('<ErrorBoundary')
  })

  it('explains the generic error a production fallback receives', () => {
    const d = diagnoseError(
      'Error: [Pyreon] This part of the page failed to render on the server. The error was reported there (registerErrorHandler); call reset() to render it again.',
    )
    expect(d?.cause).toContain('generic error')
    expect(d?.fix).toContain('registerErrorHandler')
  })

  it('does not claim an unrelated message', () => {
    expect(diagnoseError('[Pyreon] <ErrorBoundary> expects `fallback` to be a function')?.cause ?? '').not.toContain('on the server')
  })
})
