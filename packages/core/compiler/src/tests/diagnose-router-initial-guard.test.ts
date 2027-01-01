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

  it('explains a first page that is refused', () => {
    const d = diagnoseError(
      '[Pyreon Router] The first page "/orders" was refused, and there is no page to stay on. Return where to go instead, from the guard or route middleware: return \'/login\'.',
    )
    expect(d?.cause).toContain('refused /orders')
    expect(d?.fix).toContain('errorComponent')
    expect(d?.fixCode).toContain("'/login'")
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

  it('explains the same message for every way a guard cancels', () => {
    const d = diagnoseError('[Pyreon Router] Navigation guard "requireAdmin" cancelled "/admin" on a data request (/_pyreon/data): the server answered 403.')
    expect(d?.cause).toContain('/admin')
    expect(d?.fix).toContain('isServer ||')
  })

  it('explains a guard answer the router does not know', () => {
    const d = diagnoseError('[Pyreon Router] requireUser (/admin) returned null, so the navigation was cancelled. Return true (or nothing) to continue.')
    expect(d?.cause).toContain('`requireUser` on /admin returned null')
    expect(d?.fixCode).toContain("'/login'")
    const object = diagnoseError('[Pyreon Router] guard (/admin) returned an object with redirect, so the navigation was cancelled.')
    expect(object?.cause).toContain('returned an object with redirect')
    const leave = diagnoseError('[Pyreon Router] beforeLeave (/docs/(.*)) returned a number, which is not an answer, so the navigation continued.')
    expect(leave?.cause).toContain('`beforeLeave` on /docs/(.*) returned a number')
    const production = diagnoseError('[Pyreon Router] a guard or middleware returned an unknown value: https://pyreon.dev/docs/router#what-a-guard-returns')
    expect(production?.cause).toContain('A guard (or route middleware) returned a value')
  })

  it('explains runServerLoaders with a router created elsewhere', () => {
    const d = diagnoseError(
      '[Pyreon Router] runServerLoaders(router, "/admin") was given a router created at a different URL, so that path\'s guards would not run before its server loaders.',
    )
    expect(d?.cause).toContain('/admin')
    expect(d?.fixCode).toContain('createRouter({ routes, url: path })')
  })

  it('explains preloadRoute with a router created elsewhere', () => {
    const d = diagnoseError(
      '[Pyreon Router] preloadRoute(router, "/admin") was given a router created at a different URL, so that path\'s guards would not run before its loaders.',
    )
    expect(d?.cause).toContain('preloadRoute was asked for /admin')
    expect(d?.fix).toContain('router.preloadComponents(path)')
    expect(d?.fixCode).toContain('await preloadRoute(router, path, request)')
  })
})

describe('diagnoseError — a server prefetch that skips a loader', () => {
  it('names the URL and gives the preloadRoute recipe with the query', () => {
    const d = diagnoseError(
      '[Pyreon Router] prefetchLoaderData(router, "/admin") skipped 1 loader(s): the router is at another URL (the query counts), so the guards of "/admin" have not run.',
    )
    expect(d?.cause).toContain('prefetchLoaderData was asked for /admin')
    expect(d?.fixCode).toContain('url.pathname + url.search')
    expect(d?.fixCode).toContain('await preloadRoute(router, path, request)')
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

describe("diagnoseError — a guard's notFound() after another step ran", () => {
  it.each(['a step of the matched route "doc/:id" (its middleware or a beforeEnter)', 'an earlier step of the same route, or an earlier global guard,', 'another global guard'])('explains why the answer is a bare 404: %s', (what) => {
    const d = diagnoseError(`[Pyreon Router] notFound() refused "/doc/7" after ${what} had run, so the answer is a bare 404`)
    expect(d?.cause).toContain('/doc/7')
    expect(d?.fix).toContain("route's loader")
  })
})
