// @vitest-environment happy-dom
/** Where a view is in the matched chain, on the server and when the browser takes the page over. */
import { type ComponentFn, h, type VNodeChild } from '@pyreon/core'
import { createRouter, lazy, onBeforeRouteLeave, preloadRoute, type Router, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'

const View = (): VNodeChild => h(RouterView, null)

/** `asks` also stands behind the first view, where a count of the views so far would name the page. */
const routes = (asked: string[]): RouteRecord[] => {
  const Asks = (props: { name: string }) => {
    onBeforeRouteLeave(() => void asked.push(props.name))

    return h('i', null, props.name)
  }
  const Layout: ComponentFn = () => h('main', null, h('nav', null, View()), h(Asks, { name: 'layout' }), h('section', null, View()))

  return [
    { path: '/', component: () => h('h1', null, 'Home') },
    { path: '*', component: () => null },
    {
      path: '/team',
      component: Layout,
      children: [
        { path: 'board', component: () => h('p', null, 'board') },
        { path: 'inner', component: Layout, children: [{ path: 'lazy', component: lazy(async () => ({ default: () => h('p', null, 'lazy') })) }] },
      ],
    },
  ]
}

const app = (router: Router): VNodeChild => h(RouterProvider, { router }, View())

it.each([
  ['a page in a layout with two views', '/team/board', 'boardlayoutboard', ['layout']],
  ['a lazy page two layouts deep', '/team/inner/lazy', 'lazylayoutlazylayoutlazylayoutlazy', ['layout', 'layout', 'layout']],
])('the browser keeps %s', async (_name, url, text, asks) => {
  const server = createRouter({ mode: 'history', routes: routes([]), url })
  await preloadRoute(server, url)
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = await renderToString(app(server) as never)
  expect(el.textContent).toBe(text)

  window.history.replaceState(null, '', url)
  const asked: string[] = []
  const router = createRouter({ mode: 'history', routes: routes(asked) })
  await preloadRoute(router, url)
  const sent = [...el.querySelectorAll('p')]
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const unmount = hydrateRoot(el, app(router))
  await new Promise((done) => setTimeout(done, 5))
  expect(el.textContent).toBe(text)
  expect([...el.querySelectorAll('p')]).toEqual(sent)
  expect(el.querySelector('p')).toBe(sent[0])
  expect(warn).not.toHaveBeenCalled()

  await router.push(`${url}?tab=a`)
  expect(asked).toEqual([])
  await router.push('/')
  expect(asked).toEqual(asks)
  expect(el.textContent).toBe('Home')
  unmount()
  router.destroy()
  warn.mockRestore()
})
