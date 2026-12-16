import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { NotFoundBoundary, notFound, redirect, RouterView } from '@pyreon/router'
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
      // Handled by the boundary: not a failed response.
      expect(seen).toEqual([])
    })

    test(`${mode}: a route errorComponent renders the error page with 200`, async () => {
      const handler = createHandler({ App, routes, mode })
      const res = await handler(new Request('http://localhost/route-boundary'))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('<p id="route-error">route error: render exploded</p>')
    })

    test(`${mode}: notFound() passes a plain boundary and reaches NotFoundBoundary`, async () => {
      const handler = createHandler({ App, routes, mode })
      const html = await (await handler(new Request('http://localhost/missing'))).text()
      expect(html).toContain('<p id="nf">no such thing</p>')
      expect(html).not.toContain('caught:')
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
