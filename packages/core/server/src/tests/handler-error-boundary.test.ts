import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, h, lazy, registerErrorHandler } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { NotFoundBoundary, notFound, redirect, RouterView } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHandler } from '../handler'

// #5185: a page that wraps a failing part in an <ErrorBoundary> answers 200
// with the fallback in that part's place (string and stream mode), instead of
// a 500 for the whole page. `redirect()` thrown while a component renders is
// not an error: it is answered as a redirect (string mode), never swallowed
// into a fallback. `notFound()` reaches the NotFoundBoundary it is meant for.
describe('createHandler — <ErrorBoundary> during the server render', () => {
  const Boom: ComponentFn = () => {
    throw new Error('render exploded')
  }
  const TitledBoom: ComponentFn = () => {
    useHead({ title: 'Failed part title' })
    return h(Boom, null)
  }
  const fallback = (err: unknown): VNodeChild => h('p', { id: 'fb' }, `caught: ${(err as Error).message}`)
  const Page: ComponentFn = () => {
    useHead({ title: 'Page title' })
    return h('main', null, h('h1', null, 'intact'), h(ErrorBoundary, { fallback }, h(TitledBoom, null)), h('footer', null, 'end'))
  }
  const Redirecting: ComponentFn = () => h(ErrorBoundary, { fallback }, h(() => redirect('/login', 303), null))
  const Missing: ComponentFn = () =>
    h(NotFoundBoundary, { fallback: h('p', { id: 'nf' }, 'no such thing') }, h(ErrorBoundary, { fallback }, h(() => notFound(), null)))
  const ErrorPage: ComponentFn = (props) => h('p', { id: 'route-error' }, `route error: ${(props.error as Error).message}`)
  const routes = [
    { path: '/', component: Page },
    { path: '/redirect', component: Redirecting },
    { path: '/missing', component: Missing },
    { path: '/route-boundary', component: Boom, errorComponent: ErrorPage },
    // A code-split error page (zero's shape for a page's own `error` export).
    { path: '/lazy-error-page', component: Boom, errorComponent: lazy(() => Promise.resolve({ default: ErrorPage })) },
  ]
  const App: ComponentFn = () => h(RouterView, null)

  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: 200, the fallback in place, the rest of the page and its head intact`, async () => {
      const seen: unknown[] = []
      const handler = createHandler({ App, routes, mode, onError: (e) => void seen.push(e) })
      const res = await handler(new Request('http://localhost/'))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('<h1>intact</h1>')
      expect(html).toContain('<p id="fb">caught: render exploded</p>')
      expect(html).toContain('<footer>end</footer>')
      expect(html).toContain('<title>Page title</title>')
      // What the failed part registered left the document with it.
      expect(html).not.toContain('Failed part title')
      // Handled by the boundary, and still reported to monitoring: once,
      // with the error thrown (not the generic one a production fallback shows).
      expect(seen).toHaveLength(1)
      expect((seen[0] as Error).message).toBe('render exploded')
    })

    test(`${mode}: a route errorComponent renders the error page and answers 500`, async () => {
      const seen: unknown[] = []
      const handler = createHandler({ App, routes, mode, onError: (e) => void seen.push(e) })
      const res = await handler(new Request('http://localhost/route-boundary'))
      expect(res.status).toBe(500)
      expect(await res.text()).toContain('<p id="route-error">route error: render exploded</p>')
      expect(seen.map((e) => (e as Error).message)).toEqual(['render exploded'])
    })

    test(`${mode}: a lazy error page component loads and renders (500)`, async () => {
      const handler = createHandler({ App, routes, mode })
      const res = await handler(new Request('http://localhost/lazy-error-page'))
      expect(res.status).toBe(500)
      expect(await res.text()).toContain('<p id="route-error">route error: render exploded</p>')
    })

    test(`${mode}: notFound() passes a plain boundary, reaches NotFoundBoundary and answers 404 (#5210)`, async () => {
      const seen: unknown[] = []
      const handler = createHandler({ App, routes, mode, onError: (e) => void seen.push(e) })
      const res = await handler(new Request('http://localhost/missing'))
      expect(res.status).toBe(404)
      const html = await res.text()
      expect(html).toContain('<p id="nf">no such thing</p>')
      expect(html).not.toContain('caught:')
      // Flow control, as a loader's notFound(): not an error for onError.
      expect(seen).toEqual([])
    })
  }

  test('string: redirect() thrown while a component renders answers the redirect', async () => {
    const handler = createHandler({ App, routes })
    const res = await handler(new Request('http://localhost/redirect'))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/login')
  })

  test('stream: redirect() is never swallowed into a boundary fallback', async () => {
    const handler = createHandler({ App, routes, mode: 'stream' })
    const html = await (await handler(new Request('http://localhost/redirect'))).text()
    expect(html).not.toContain('caught:')
  })
})

// #5185: a page that showed a fallback is not the page. When that is known
// before the headers go out it answers `Cache-Control: no-store`, whatever
// shared caching the middleware set (the per-visitor rule's header list). In
// stream mode that is a failure in the shell; a later one cannot change the
// headers already sent.
describe('createHandler — a page that showed a boundary fallback is not cached', () => {
  const Sync: ComponentFn = () => {
    throw new Error('sync failure')
  }
  const Late = (async () => {
    await new Promise((r) => setTimeout(r, 5))
    throw new Error('late failure')
  }) as unknown as ComponentFn
  const fallback = (): VNodeChild => h('p', { id: 'fb' }, 'fallback')
  const pageWith = (child: VNodeChild): ComponentFn => () => h('main', null, h('h1', null, 'page'), h(ErrorBoundary, { fallback }, child))
  const routes = [
    { path: '/sync', component: pageWith(h(Sync, null)) },
    { path: '/late', component: pageWith(h(Late, null)) },
    { path: '/fine', component: pageWith(h('p', null, 'fine')) },
  ]
  const App: ComponentFn = () => h(RouterView, null)
  const SHARED = 'public, s-maxage=60'
  const caching = (ctx: { headers: Headers }) => {
    ctx.headers.set('cache-control', SHARED)
    ctx.headers.set('cdn-cache-control', 'max-age=600')
    ctx.headers.set('surrogate-control', 'max-age=600')
  }
  const cacheHeaders = (res: Response) => [
    res.headers.get('cache-control'),
    res.headers.get('cdn-cache-control'),
    res.headers.get('surrogate-control'),
    res.headers.get('x-pyreon-per-visitor'),
  ]

  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: a failure before the headers answers no-store, every shared-cache header removed`, async () => {
      const res = await createHandler({ App, routes, mode, middleware: [caching] })(new Request('http://localhost/sync'))
      expect(res.status).toBe(200)
      expect(cacheHeaders(res)).toEqual(['no-store', null, null, null])
      expect(await res.text()).toContain('<p id="fb">fallback</p>')
    })

    test(`${mode}: a page with no failure keeps the headers the middleware set`, async () => {
      const res = await createHandler({ App, routes, mode, middleware: [caching] })(new Request('http://localhost/fine'))
      expect(cacheHeaders(res)).toEqual([SHARED, 'max-age=600', 'max-age=600', null])
      await res.text()
    })
  }

  test('string: an async child that fails is known before the headers too', async () => {
    const res = await createHandler({ App, routes, mode: 'string', middleware: [caching] })(new Request('http://localhost/late'))
    expect(cacheHeaders(res)[0]).toBe('no-store')
    await res.text()
  })

  test('stream: a failure after the shell went out changes nothing already sent, and is reported once', async () => {
    const seen: unknown[] = []
    const res = await createHandler({ App, routes, mode: 'stream', middleware: [caching], onError: (e) => void seen.push(e) })(
      new Request('http://localhost/late'),
    )
    expect(res.status).toBe(200)
    expect(cacheHeaders(res)[0]).toBe(SHARED)
    // The awaited child released the boundary: its failure is left out in
    // place, as with no boundary (no fallback after content already sent).
    const html = await res.text()
    expect(html).toContain('<h1>page</h1>')
    expect(html).toContain('<!--pyreon-error-->')
    expect(html).not.toContain('<p id="fb">fallback</p>')
    expect(seen.map((e) => (e as Error).message)).toEqual(['late failure'])
  })
})

// #5185 review: a caught error reaches monitoring once, with the error thrown;
// the status follows the boundary that caught it.
describe('createHandler — what a caught error reports, and the status it answers', () => {
  const Boom: ComponentFn = () => {
    throw new Error('render exploded')
  }
  const rethrow = (err: unknown): VNodeChild => {
    throw err
  }
  const outerFallback = (err: unknown): VNodeChild => h('p', { id: 'outer' }, `outer: ${(err as Error).message}`)
  // The inner fallback rethrows what it caught; the outer boundary takes it.
  const Rethrown: ComponentFn = () =>
    h(ErrorBoundary, { fallback: outerFallback }, h(ErrorBoundary, { fallback: rethrow }, h(Boom, null)))
  // The inner fallback rethrows and nothing outside takes it: the render fails.
  const Uncaught: ComponentFn = () => h(ErrorBoundary, { fallback: rethrow }, h(Boom, null))
  // A NotFoundBoundary showed its fallback inside a part that a plain boundary
  // then dropped: the page shows the plain fallback, not the not-found one.
  const Dropped: ComponentFn = () =>
    h(
      ErrorBoundary,
      { fallback: outerFallback },
      h(NotFoundBoundary, { fallback: h('p', { id: 'nf' }, 'gone') }, h(() => notFound(), null)),
      h(Boom, null),
    )
  const ErrorPage: ComponentFn = () => h('p', { id: 'route-error' }, 'route error page')
  // A small boundary inside a route that has an error page: the page works.
  const SmallPart: ComponentFn = () =>
    h('main', null, h('h1', null, 'works'), h(ErrorBoundary, { fallback: outerFallback }, h(Boom, null)))
  const routes = [
    { path: '/rethrown', component: Rethrown },
    { path: '/uncaught', component: Uncaught },
    { path: '/dropped', component: Dropped },
    { path: '/small', component: SmallPart, errorComponent: ErrorPage },
  ]
  const heard: unknown[] = []
  const App: ComponentFn = () => h(RouterView, null)
  // A request-scoped registerErrorHandler, registered in middleware.
  const middleware = [
    () => {
      registerErrorHandler((ctx) => void heard.push(ctx.error))
    },
  ]

  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    heard.length = 0
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}: a fallback that rethrows to the boundary outside is reported once`, async () => {
      const seen: unknown[] = []
      const handler = createHandler({ App, routes, mode, middleware, onError: (e) => void seen.push(e) })
      const res = await handler(new Request('http://localhost/rethrown'))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('<p id="outer">outer: render exploded</p>')
      expect(seen.map((e) => (e as Error).message)).toEqual(['render exploded'])
      expect(heard.map((e) => (e as Error).message)).toEqual(['render exploded'])
    })

    test(`${mode}: a fallback that rethrows and fails the render is reported once`, async () => {
      const seen: unknown[] = []
      const handler = createHandler({ App, routes, mode, middleware, onError: (e) => void seen.push(e) })
      const res = await handler(new Request('http://localhost/uncaught'))
      await res.text()
      expect(seen.map((e) => (e as Error).message)).toEqual(['render exploded'])
      expect(heard.map((e) => (e as Error).message)).toEqual(['render exploded'])
    })

    test(`${mode}: a not-found fallback an enclosing boundary dropped does not make the page a 404`, async () => {
      const handler = createHandler({ App, routes, mode })
      const res = await handler(new Request('http://localhost/dropped'))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('<p id="outer">outer: render exploded</p>')
      expect(html).not.toContain('gone')
    })

    test(`${mode}: a small boundary inside a route with an error page answers 200`, async () => {
      const handler = createHandler({ App, routes, mode })
      const res = await handler(new Request('http://localhost/small'))
      expect(res.status).toBe(200)
      const html = await res.text()
      expect(html).toContain('<h1>works</h1>')
      expect(html).not.toContain('route error page')
    })
  }
})
