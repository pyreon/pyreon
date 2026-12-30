// @vitest-environment happy-dom
/** Somebody types into the page that the server sent, before the browser has taken it over, and clicks a link by mistake. */
import { h, type VNodeChild } from '@pyreon/core'
import { createRouter, preloadRoute, type Router, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { _beforeHydration } from '@pyreon/router/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'

const app = (router: Router): VNodeChild => h(RouterProvider, { router }, h(RouterView, null))

/** The page of the server at `/form`, a name typed into it, and the router that is about to take it over. */
async function typed(record: Partial<RouteRecord>, routes: RouteRecord[], hasData: boolean) {
  const pages = (own: Partial<RouteRecord>): RouteRecord[] => [
    { path: '/form', component: () => h('input', { name: 'city' }), ...own },
    ...routes,
    { path: '*', component: () => 'not found' },
  ]
  const server = createRouter({ mode: 'history', routes: pages({}), url: '/form' })
  await preloadRoute(server, '/form')
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = await renderToString(app(server) as never)
  const input = el.querySelector('input')!
  input.value = 'Brno'
  window.history.replaceState(null, '', '/form')
  const router = createRouter({ mode: 'history', routes: pages(record) })

  return { el, input, router, wait: _beforeHydration(router as never, hasData) }
}

/** Taken over: it is the same field, with what was typed. */
async function expectKept({ el, input, router, wait }: Awaited<ReturnType<typeof typed>>): Promise<void> {
  expect(await wait).toBe(true)
  const unmount = hydrateRoot(el, app(router))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(el.querySelector('input')).toBe(input)
  expect(input.value).toBe('Brno')
  unmount()
  el.remove()
}

it('a click that is refused before the page is taken over leaves the page as it is', async () => {
  let allow!: (answer: true) => void
  const allowed = new Promise<true>((resolve) => (allow = resolve))
  const page = await typed({ beforeEnter: () => allowed, beforeLeave: () => false }, [{ path: '/next', component: () => 'next' }], true)
  expect(await page.router.push('/next')).toBe('cancelled')
  allow(true)
  await expectKept(page)
})

it('the same while the data of the page is on its way: it stays until the click is answered', async () => {
  let answer!: (value: false) => void
  const thinks = new Promise<false>((resolve) => (answer = resolve))
  const loader = vi.fn(async () => (await new Promise((resolve) => setTimeout(resolve, 5)), 'data'))
  const page = await typed({ loader }, [{ path: '/next', component: () => 'next', beforeEnter: () => thinks }], false)
  const taken = vi.fn()
  void page.wait.then(taken)
  await new Promise((resolve) => setTimeout(resolve, 1))
  const click = page.router.push('/next')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(taken).not.toHaveBeenCalled()
  expect(page.el.querySelector('input')).toBe(page.input)
  answer(false)
  expect(await click).toBe('cancelled')
  await expectKept(page)
})
