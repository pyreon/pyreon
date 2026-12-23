import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, h, lazy, registerErrorHandler, Suspense } from '@pyreon/core'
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

  test('stream: redirect() is never swallowed into a boundary fallback, and answers the redirect (#5209)', async () => {
    const handler = createHandler({ App, routes, mode: 'stream' })
    const res = await handler(new Request('http://localhost/redirect'))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/login')
    expect(await res.text()).not.toContain('caught:')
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

  test('stream: a failure after the shell went out keeps the status and headers, swaps in the fallback, and is reported once', async () => {
    const seen: unknown[] = []
    const res = await createHandler({ App, routes, mode: 'stream', middleware: [caching], onError: (e) => void seen.push(e) })(
      new Request('http://localhost/late'),
    )
    expect(res.status).toBe(200)
    expect(cacheHeaders(res)[0]).toBe(SHARED)
    // The awaited child released the boundary: its failure cannot take back
    // what went out, so a marker follows the range with the script that swaps
    // the fallback (carried as a script string) in (#5185).
    const html = await res.text()
    expect(html).toContain('<h1>page</h1>')
    expect(html).toMatch(/<!--\/\$--><!--pyreon-l:\d+--><template>[\s\S]*?<\/template><script>\(function\(i,k,s,h\)\{/)
    expect(html).toContain(
      '<template><!--$--><!--pyreon-eb:Error:late%20failure--><p id="fb">fallback</p><!--/$--></template><script>',
    )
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

// #5205 review: flow control a boundary passes or a NotFoundBoundary takes
// (`notFound()`, `redirect()`) is never reported as a caught error: no
// `registerErrorHandler`, no `onError`, no `[Pyreon SSR] <ErrorBoundary>` log.
describe('createHandler — flow control is not a caught error', () => {
  const plain = (): VNodeChild => h('p', null, 'plain fallback')
  const Missing: ComponentFn = () => h(NotFoundBoundary, { fallback: h('p', { id: 'nf' }, 'gone') }, h(() => notFound(), null))
  const Redirecting: ComponentFn = () =>
    h('main', null, h(ErrorBoundary, { fallback: plain }, h(() => redirect('/login', 303), null)))
  const routes = [
    { path: '/missing', component: Missing },
    { path: '/redirect', component: Redirecting },
  ]
  const App: ComponentFn = () => h(RouterView, null)
  const heard: unknown[] = []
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
  const caughtLogs = (): unknown[] =>
    errorSpy.mock.calls.filter((args: unknown[]) => String(args[0]).includes('<ErrorBoundary> caught'))

  for (const mode of ['string', 'stream'] as const) {
    for (const path of ['/missing', '/redirect']) {
      test(`${mode}: ${path} reports nothing`, async () => {
        const seen: unknown[] = []
        const handler = createHandler({ App, routes, mode, middleware, onError: (e) => void seen.push(e) })
        const res = await handler(new Request(`http://localhost${path}`))
        await res.text()
        if (path === '/missing') expect(res.status).toBe(404)
        expect(heard).toEqual([])
        expect(seen).toEqual([])
        expect(caughtLogs()).toEqual([])
      })
    }
  }
})

// #5205 review: a boundary's held bytes count toward the first flush. A large
// synchronous page inside a route's error page boundary (every zero route has
// one) streams as early, and in as many chunks, as the same page without it;
// a small page that fails before the headers still answers 500.
describe('createHandler (stream) — a large synchronous page inside a boundary is not held to its end', () => {
  const Big: ComponentFn = () =>
    h('main', null, ...Array.from({ length: 4000 }, (_, i) => h('p', null, `row ${i} ${'x'.repeat(240)}`)))
  const ErrorPage: ComponentFn = () => h('p', { id: 'route-error' }, 'route error page')
  const App: ComponentFn = () => h(RouterView, null)

  async function chunksOf(withErrorPage: boolean): Promise<{ status: number; sizes: number[] }> {
    const routes = [{ path: '/', component: Big, ...(withErrorPage ? { errorComponent: ErrorPage } : {}) }]
    const res = await createHandler({ App, routes, mode: 'stream' })(new Request('http://localhost/'))
    const reader = res.body!.getReader()
    const sizes: number[] = []
    for (let r = await reader.read(); !r.done; r = await reader.read()) sizes.push(r.value.byteLength)

    return { status: res.status, sizes }
  }

  test('first chunk and chunk count match the page without a boundary', async () => {
    const baseline = await chunksOf(false)
    const bounded = await chunksOf(true)
    expect(bounded.status).toBe(200)
    expect(baseline.sizes.length).toBeGreaterThan(50)
    // Held to the end of the render, the page went out in about 3 chunks, the
    // first one ~1 MB (the headers waited for it).
    expect(bounded.sizes.length).toBeGreaterThanOrEqual(baseline.sizes.length - 2)
    expect(bounded.sizes[0]!).toBeLessThan(64 * 1024)
  })
})

// #5205 review: `prerender()` writes a page only when it is the page. One an
// `<ErrorBoundary>` showed its fallback in is recorded as an error and not
// written, in string and stream mode, as zero's SSG does.
describe('prerender — a page that showed a boundary fallback is not written', () => {
  const Boom: ComponentFn = () => {
    throw new Error('render exploded')
  }
  const Page: ComponentFn = () =>
    h('main', null, h('h1', null, 'page'), h(ErrorBoundary, { fallback: () => h('p', null, 'fallback') }, h(Boom, null)))
  const Fine: ComponentFn = () => h('h1', null, 'fine')
  const App: ComponentFn = () => h(RouterView, null)
  const routes = [
    { path: '/', component: Page },
    { path: '/fine', component: Fine },
  ]
  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  for (const mode of ['string', 'stream'] as const) {
    test(`${mode}`, async () => {
      const { existsSync } = await import('node:fs')
      const { rm } = await import('node:fs/promises')
      const { prerender } = await import('../ssg')
      const outDir = `/tmp/pyreon-ssg-fallback-${mode}-${Date.now()}`
      try {
        const result = await prerender({ handler: createHandler({ App, routes, mode }), paths: ['/', '/fine'], outDir })
        expect(result.pages).toBe(1)
        expect(result.errors.map((e) => e.path)).toEqual(['/'])
        expect(String((result.errors[0]!.error as Error).message)).toContain('was not prerendered: a part of the page is missing. A component threw')
        expect(existsSync(`${outDir}/index.html`)).toBe(false)
        expect(existsSync(`${outDir}/fine/index.html`)).toBe(true)
      } finally {
        await rm(outDir, { recursive: true, force: true })
      }
    })
  }
})

describe('prerender — a page with a part that was not ready in time', () => {
  test('is an error with its path, and not written', async () => {
    const { existsSync } = await import('node:fs')
    const { rm } = await import('node:fs/promises')
    const { prerender } = await import('../ssg')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const part = (ms: number): ComponentFn => () =>
      h(Suspense, { fallback: h('i', null, 'wait') }, h((async () => {
        await new Promise((resolve) => setTimeout(resolve, ms))

        return h('p', null, 'part')
      }) as never, null))
    const handler = createHandler({
      App: () => h(RouterView, null),
      routes: [
        { path: '/slow', component: part(100) },
        { path: '/fast', component: part(1) },
      ],
      mode: 'stream',
      suspenseTimeoutMs: 20,
    })
    const outDir = `/tmp/pyreon-ssg-late-part-${Date.now()}`
    try {
      const result = await prerender({ handler, paths: ['/slow', '/fast'], outDir })
      expect([result.pages, result.errors.map((e) => e.path)]).toEqual([1, ['/slow']])
      expect(String(result.errors[0]!.error)).toContain('/slow was not prerendered: a part of the page is missing')
      expect([existsSync(`${outDir}/slow/index.html`), existsSync(`${outDir}/fast/index.html`)]).toEqual([false, true])
    } finally {
      warn.mockRestore()
      await rm(outDir, { recursive: true, force: true })
    }
  })
})

// #5205 review: a component that fails after its boundary was released (the
// boundary held a flush batch) leaves a hole in a page whose headers went
// out. That page is not the page either: `prerender()` does not write it, and
// the request's mark says so (`_requestShowedFallback`, which ISR reads).
describe('stream — a failure after the boundary released its children is never kept', () => {
  const Late: ComponentFn = () => {
    throw new Error('late failure')
  }
  const Page: ComponentFn = () =>
    h('main', null, ...Array.from({ length: 400 }, (_, i) => h('p', null, `row ${i} ${'x'.repeat(240)}`)), h(Late, null))
  const ErrorPage: ComponentFn = () => h('p', null, 'route error page')
  const Fine: ComponentFn = () => h('h1', null, 'fine')
  const App: ComponentFn = () => h(RouterView, null)
  const routes = [
    { path: '/', component: Page, errorComponent: ErrorPage },
    { path: '/fine', component: Fine },
  ]
  let errorSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => errorSpy.mockRestore())

  test('the route error page is swapped in; the status already sent stays 200 (#5185)', async () => {
    const res = await createHandler({ App, routes, mode: 'stream' })(new Request('http://localhost/'))
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toMatch(/<!--pyreon-l:\d+--><template>[\s\S]*?<\/template><script>\(function\(i,k,s,h\)\{/)
    expect(html).toMatch(/<template><!--\$-->(?:<!--[^>]*-->)?<p>route error page<\/p><!--\/\$--><\/template><script>/)
  })

  test('prerender() records it and writes no file', async () => {
    const { existsSync } = await import('node:fs')
    const { rm } = await import('node:fs/promises')
    const { prerender } = await import('../ssg')
    const outDir = `/tmp/pyreon-ssg-late-hole-${Date.now()}`
    try {
      const result = await prerender({ handler: createHandler({ App, routes, mode: 'stream' }), paths: ['/', '/fine'], outDir })
      expect(result.errors.map((e) => e.path)).toEqual(['/'])
      expect(result.pages).toBe(1)
      expect(existsSync(`${outDir}/index.html`)).toBe(false)
      expect(existsSync(`${outDir}/fine/index.html`)).toBe(true)
    } finally {
      await rm(outDir, { recursive: true, force: true })
    }
  })
})
