// @vitest-environment happy-dom
/** Somebody types into the page that the server sent, before the browser has taken it over, and clicks a link by mistake. */
import { h, type VNodeChild } from '@pyreon/core'
import { createRouter, preloadRoute, type Router, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { _beforeHydration } from '@pyreon/router/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'

const app = (router: Router): VNodeChild => h(RouterProvider, { router }, h(RouterView, null))

it('a click that is refused before the page is taken over leaves the page as it is', async () => {
  let allow!: (answer: true) => void
  const allowed = new Promise<true>((resolve) => (allow = resolve))
  const routes = (guard: () => true | Promise<true>): RouteRecord[] => [
    { path: '/form', component: () => h('input', { name: 'city' }), beforeEnter: guard, beforeLeave: () => false },
    { path: '/next', component: () => 'next' },
    { path: '*', component: () => 'not found' },
  ]
  const server = createRouter({ mode: 'history', routes: routes(() => true), url: '/form' })
  await preloadRoute(server, '/form')
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = await renderToString(app(server) as never)
  const input = el.querySelector('input')!
  input.value = 'Brno'

  window.history.replaceState(null, '', '/form')
  const router = createRouter({ mode: 'history', routes: routes(() => allowed) })
  const wait = _beforeHydration(router as never, true)
  expect(await router.push('/next')).toBe('cancelled')
  allow(true)
  expect(await wait).toBe(true)
  const unmount = hydrateRoot(el, app(router))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(el.querySelector('input')).toBe(input)
  expect(input.value).toBe('Brno')
  unmount()
  el.remove()
})
