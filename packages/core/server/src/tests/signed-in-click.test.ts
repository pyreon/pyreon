// @vitest-environment happy-dom
/** "Who is signed in" of the router's docs, in the browser: a click, and what runs again on the first page. */
import { h } from '@pyreon/core'
import { createRouter, hydrateLoaderData, preloadRoute, type Router, RouterProvider, RouterView, serializeLoaderData, useRouter } from '@pyreon/router'
import { _beforeHydration } from '@pyreon/router/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { startClient } from '../client'
import { answerAsApi, routes } from './signed-in.fixture'

let host: HTMLElement
let router: Router
let stop: () => void

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  stop()
  host.remove()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const App = () => {
  router = useRouter()

  return h(RouterView, null)
}

describe('a loader that asks who is signed in, on a click', () => {
  test('shows the page to a visitor with a session, and asks at every navigation', async () => {
    let jar = 'sid=ada'
    const asked = answerAsApi(() => jar)
    stop = startClient({ App, routes, container: host })
    await router.push('/members/orders')
    expect(host.textContent).toBe('AdaOrders')
    expect(asked).toEqual(['/api/me'])

    await router.push('/members/invoices')
    expect(host.textContent).toBe('AdaInvoices')
    expect(asked).toHaveLength(2)

    jar = ''
    await router.push('/members/orders')
    expect(router.currentRoute().path).toBe('/login')
    expect(host.textContent).toBe('Login')
  })

  test('sends a visitor without a session to /login', async () => {
    answerAsApi(() => '')
    stop = startClient({ App, routes, container: host })
    await router.push('/members/orders')
    expect(router.currentRoute().path).toBe('/login')
    expect(host.textContent).toBe('Login')
  })
})

test('a global guard runs on the server and again in the browser before the page, and the loader does not', async () => {
  const url = '/members/orders'
  const asked = answerAsApi(() => 'sid=ada')
  const ran: string[] = []
  const make = (side: string): Router =>
    createRouter({
      mode: 'history',
      routes,
      ...(side === 'server' && { url }),
      beforeEach: [(to) => void ran.push(`${side} ${to.path}`)],
    })
  const page = (of: Router) => h(RouterProvider, { router: of }, h(RouterView, null))

  const server = make('server')
  await preloadRoute(server, url)
  host.innerHTML = await renderToString(page(server))
  expect(host.textContent).toBe('AdaOrders')
  expect(ran).toEqual([`server ${url}`])

  window.history.replaceState(null, '', url)
  router = make('browser')
  hydrateLoaderData(router as never, serializeLoaderData(server as never))
  const sent = host.querySelector('h1')
  expect(await _beforeHydration(router as never, false)).toBe(true)
  expect(ran).toEqual([`server ${url}`, `browser ${url}`])
  stop = hydrateRoot(host, page(router))
  expect(host.querySelector('h1')).toBe(sent)
  expect(host.textContent).toBe('AdaOrders')
  expect(ran).toHaveLength(2)
  expect(asked).toHaveLength(1)
})
