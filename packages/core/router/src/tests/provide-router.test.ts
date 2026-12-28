import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, provideRouter, RouterView, useRouter } from '../index'

test('provideRouter provides the router and disposes it with the component', () => {
  const router = createRouter({ mode: 'memory', url: '/', routes: [{ path: '/', component: () => h('b', null, 'home') }] })
  const dispose = vi.spyOn(router, 'destroy')
  let seen: unknown
  const Child = () => {
    seen = useRouter()

    return h(RouterView, null)
  }
  const App = () => {
    provideRouter(router)

    return h(Child, null)
  }
  const el = document.createElement('div')
  const unmount = mount(h(App, null), el)
  expect(seen).toBe(router)
  expect(el.querySelector('b')!.textContent).toBe('home')
  expect(dispose).not.toHaveBeenCalled()
  unmount()
  expect(dispose).toHaveBeenCalledTimes(1)
})
