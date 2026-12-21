import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

// The router's dev warnings for a guard or route middleware that throws on the
// initial navigation (the REAL runtime text, `${what}` filled in). On the
// server a throw fails closed (#5102); on the client it cancels.
describe('diagnoseError — a guard that throws on the initial navigation', () => {
  it('explains the server warning: fail closed, decide with isServer', () => {
    for (const what of ['Navigation guard', 'Route middleware']) {
      const d = diagnoseError(
        `[Pyreon Router] ${what} threw during SSR on the initial navigation — the route is not rendered and the request fails with this error. A guard that can only decide in the browser must return a value on the server itself (\`isServer\` from @pyreon/reactivity): Error: auth service down`,
      )
      expect(d?.cause).toContain(`A ${what.toLowerCase()} threw while the server evaluated`)
      expect(d?.cause).toContain('fails closed')
      expect(d?.fix).toContain('isServer')
    }
  })

  it('explains the client warning: the deep link was cancelled', () => {
    const d = diagnoseError(
      '[Pyreon Router] Navigation guard threw on the initial navigation — navigation cancelled: Error: x',
    )
    expect(d?.cause).toContain('A navigation guard threw on the client')
  })
})

describe('diagnoseError — guards and the data endpoint', () => {
  it('explains a guard that returned false on a data request', () => {
    const d = diagnoseError(
      '[Pyreon Router] Navigation guard "requireAdmin" returned false for "/admin" on a data request (/_pyreon/data): the server answered 403 and the route\'s server loader did not run.',
    )
    expect(d?.cause).toContain('/admin')
    expect(d?.cause).toContain('403')
    expect(d?.fix).toContain('isServer ||')
  })

  it('explains runServerLoaders with a router created elsewhere', () => {
    const d = diagnoseError(
      '[Pyreon Router] runServerLoaders(router, "/admin") was given a router created at a different URL, so that path\'s guards would not run before its server loaders.',
    )
    expect(d?.cause).toContain('/admin')
    expect(d?.fixCode).toContain('createRouter({ routes, url: path })')
  })
})

describe('diagnoseError — a late `from`', () => {
  it('explains a `from` passed after the initial navigation started', () => {
    const d = diagnoseError(
      '[Pyreon Router] A `from` was passed after the initial navigation had started, so the guards saw the START route instead. Call runServerLoaders synchronously right after createRouter (the initial navigation starts on the next microtask).',
    )
    expect(d?.cause).toContain('START route')
    expect(d?.fixCode).toContain('runServerLoaders(router, path, request, { from })')
  })
})

describe('diagnoseError — SSG and a guard notFound()', () => {
  it('explains a path not prerendered because a guard threw notFound()', () => {
    const d = diagnoseError(
      "[Pyreon] /admin was not prerendered: a guard or route middleware threw notFound(). Throw notFound() from the route's loader to prerender a not-found page.",
    )
    expect(d?.cause).toContain('bare 404')
    expect(d?.fix).toContain("route's loader")
  })
})

// The real dev warnings of a guard's notFound() page (#5114), `${to.path}` filled in.
describe("diagnoseError — a guard's notFound() page", () => {
  it('explains a guard of the not-found page that threw', () => {
    const d = diagnoseError(
      '[Pyreon] A guard of the not-found page for "/shop/item" threw, so the guard\'s notFound() is answered without a page. Fix the guard, or let it return false.',
    )
    expect(d?.cause).toContain('/shop/item')
    expect(d?.cause).toContain('bare 404')
    expect(d?.fix).toContain('to.isNotFound === true')
  })

  it('explains a not-found page chunk that could not load', () => {
    const d = diagnoseError(
      '[Pyreon] The not-found page for "/dash" could not load, so the navigation was cancelled. Reload the page to get the current deploy.',
    )
    expect(d?.cause).toContain('/dash')
    expect(d?.cause).toContain('chunk')
    expect(d?.fix).toContain('Reload')
  })

  it('an unrelated not-found message matches neither', () => {
    const d = diagnoseError('[Pyreon] The page for "/x" could not load.')
    expect(d?.cause ?? '').not.toContain('picks the not-found page')
    expect(d?.cause ?? '').not.toContain('not-found page above it is guarded')
  })
})
