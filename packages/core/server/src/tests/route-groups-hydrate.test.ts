// @vitest-environment happy-dom
/** The browser takes over a server's page whose route is in a group without a component. */
import { type ComponentFn, h, type VNodeChild } from '@pyreon/core'
import { createRouter, lazy, preloadRoute, type Router, type RouteRecord, RouterProvider, RouterView, useLoaderData } from '@pyreon/router'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'

const Page: ComponentFn = () => {
  const data = useLoaderData()

  return h('p', null, () => String(data()))
}

const plain = (html: string): string => html.replace(/<!--.*?-->/g, '').replace(/(data-pyreon-router-view)="\w*"/g, '$1')

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
const routes = (component: NonNullable<RouteRecord['component']>): RouteRecord[] => [
  { path: '/', component: () => h('h1', null, 'Home') },
  { path: '/admin', loader: async () => 'team', children: [{ path: '', children: [{ path: 'users', component }] }] },
]

it.each([
  ['a page', () => Page],
  ['a lazy page', () => lazy(async () => ({ default: Page }))],
])('the browser keeps the elements of %s', async (_name, component) => {
  const make = (url?: string): Router => createRouter({ mode: 'history', ...(url && { url }), routes: routes(component()) })
  const page = (router: Router): VNodeChild => h(RouterProvider, { router }, h(RouterView, null))
  const server = make('/admin/users')
  await preloadRoute(server, '/admin/users')
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = await renderToString(page(server) as never)
  expect(plain(el.innerHTML)).toBe('<div data-pyreon-router-view><p>team</p></div>')

  window.history.replaceState(null, '', '/admin/users')
  const router = make()
  await preloadRoute(router, '/admin/users')
  const sent = el.querySelector('p')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const unmount = hydrateRoot(el, page(router))
  await new Promise((r) => setTimeout(r, 5))
  expect(plain(el.innerHTML)).toBe('<div data-pyreon-router-view><p>team</p></div>')
  expect(el.querySelector('p')).toBe(sent)
  expect(warn).not.toHaveBeenCalled()
  await router.push('/')
  expect(plain(el.innerHTML)).toBe('<div data-pyreon-router-view><h1>Home</h1></div>')
  unmount()
  warn.mockRestore()
})
