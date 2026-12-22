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

describe('diagnose: a component redirect() in a streamed render (#5209)', () => {
  it('explains a throwing onFlowControl', () => {
    const d = diagnoseError('[Pyreon SSR] renderToStream onFlowControl threw; the stream went on: Error: oops')
    expect(d?.cause).toContain('onFlowControl')
    expect(d?.fix).toContain('getRedirectInfo')
  })

  it('explains the client-side redirect warning', () => {
    const d = diagnoseError(
      '[Pyreon] A component threw redirect("/login") after the streamed response started, so it was answered with a client-side redirect instead of a 307. Throw it from the route\'s loader or a guard to answer an HTTP redirect.',
    )
    expect(d?.cause).toContain('client-side redirect')
    expect(d?.fixCode).toContain('loader')
  })
})
