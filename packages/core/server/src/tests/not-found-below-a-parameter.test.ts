/**
 * @vitest-environment happy-dom
 *
 * The not-found page of a layout with a parameter (`/:lang`), from the real
 * handler to the browser that takes the page over.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { notFound, type RouteRecord, RouterView, useLoaderData } from '@pyreon/router'
import { startClient } from '../client'
import { createHandler } from '../handler'

const loader = vi.fn(({ params }: { params: Record<string, string> }) => `loaded ${params.lang}`)

const Lang: ComponentFn<{ params: { lang: string } }> = (props) => {
  const data = useLoaderData<string>()

  return h('section', null, () => props.params.lang, ', ', () => data(), ': ', h(RouterView, null))
}

const text = (value: string): ComponentFn => () => h('h1', null, value)

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: the `notFoundComponent` of a layout answers
const routes = [
  {
    path: '/',
    component: () => h('main', null, h(RouterView, null)),
    notFoundComponent: text('Nothing on this site'),
    children: [
      { path: '/shop', component: text('Shop') },
      {
        path: '/:lang',
        component: Lang,
        loader,
        notFoundComponent: text('Nothing in this language'),
        children: [{ path: '/:lang/items/:id', component: text('Item'), loader: () => notFound() }],
      },
    ],
  },
] as RouteRecord[]

const browser = window as unknown as { __PYREON_LOADER_DATA__?: unknown }

describe.each(['string', 'stream'] as const)('the not-found page of a layout with a parameter (%s)', (mode) => {
  const answer = async (path: string): Promise<{ status: number; body: string }> => {
    const res = await createHandler({ App: RouterView, routes, mode })(new Request(`http://localhost${path}`))

    return { status: res.status, body: await res.text() }
  }

  afterEach(() => {
    delete browser.__PYREON_LOADER_DATA__
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  test.each([
    ['an address without a route', '/fr/unknown'],
    ['a loader that finds nothing', '/fr/items/9'],
  ])('%s: status 404, and the browser takes it over as it is', async (_name, path) => {
    loader.mockClear()
    const { status, body } = await answer(path)
    expect(status).toBe(404)
    expect(loader).toHaveBeenCalledTimes(1)

    document.body.innerHTML = `<div id="app">${/<div id="app">([\s\S]*?)<\/div>\s*<script/.exec(body)![1]}</div>`
    browser.__PYREON_LOADER_DATA__ = JSON.parse(/window\.__PYREON_LOADER_DATA__\s*=\s*(\{[\s\S]*?\});?<\/script>/.exec(body)![1]!)
    window.history.replaceState(null, '', path)
    const title = document.querySelector('h1')
    expect(document.querySelector('main')!.textContent).toBe('fr, loaded fr: Nothing in this language')

    const warn = vi.spyOn(console, 'warn')
    const stop = startClient({ App: RouterView, routes })
    await new Promise((done) => setTimeout(done, 0))
    expect(document.querySelector('main')!.textContent).toBe('fr, loaded fr: Nothing in this language')
    // The same element: nothing was made anew, and the data came with the page.
    expect(document.querySelector('h1')).toBe(title)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
    stop()
    warn.mockRestore()
  })

  test('below a page that is written out it is the page of the site', async () => {
    const { status, body } = await answer('/shop/unknown')

    expect(status).toBe(404)
    expect(body).toContain('Nothing on this site')
    expect(body).not.toContain('Nothing in this language')
  })
})
