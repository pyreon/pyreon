/** Back to a page that is not there any more, and who goes for it says no, in the real history of Chromium. */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { expect, it, vi } from 'vitest'
import { createRouter, notFound, onBeforeRouteLeave, RouterProvider, RouterView, useLoaderData } from '../index'

it('the page, the address and the place in the history stay, and Back works again', async () => {
  const start = location.href
  history.replaceState(null, '', '/shop/1')
  const asked: string[] = []
  let isGone = false
  const Shop = () => {
    onBeforeRouteLeave((to) => {
      asked.push(to.path)

      return !isGone
    })

    return h('main', null, h('input', null), h(RouterView, null))
  }
  const Item = () => {
    const name = useLoaderData<string>()

    return h('p', null, () => name())
  }
  const router = createRouter({
    mode: 'history',
    routes: [
      {
        path: '/',
        component: () => h(RouterView, null),
        notFoundComponent: () => h('p', null, 'nothing here'),
        children: [
          {
            path: 'shop',
            component: Shop,
            children: [{ path: ':id', component: Item, gcTime: 0, loader: async ({ params }) => (isGone ? notFound() : `goods ${params.id}`) }],
          },
        ],
      },
    ],
  })
  const el = document.body.appendChild(document.createElement('div'))
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  await vi.waitFor(() => expect(el.textContent).toBe('goods 1'))
  await router.push('/shop/2')
  await vi.waitFor(() => expect(el.textContent).toBe('goods 2'))
  const index = () => (history.state as { __pyreonIdx?: number } | null)?.__pyreonIdx
  const place = index()
  const input = el.querySelector('input')!
  input.value = 'typed'

  isGone = true
  history.back()
  await vi.waitFor(() => expect(asked).toEqual(['/shop/1']))
  await vi.waitFor(() => expect([location.pathname, index()]).toEqual(['/shop/2', place]))
  expect(router.currentRoute().path).toBe('/shop/2')
  expect([el.textContent, el.querySelector('input') === input, input.value]).toEqual(['goods 2', true, 'typed'])

  isGone = false
  history.back()
  await vi.waitFor(() => expect(el.textContent).toBe('goods 1'))
  expect([location.pathname, asked]).toEqual(['/shop/1', ['/shop/1']])
  unmount()
  router.destroy()
  el.remove()
  history.replaceState(null, '', start)
})
