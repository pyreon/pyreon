/**
 * `<RouterView>` in components written for React: their body runs again on every
 * state change, and each view still shows the record after the one around it.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { useState } from '../index'
import { jsx, jsxs } from '../jsx-runtime'

const wait = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms))
let end: () => void = () => {}
afterEach(() => end())

/** Two layouts in each other, a page in the inner one and a page beside it. */
function start(Outer: () => VNodeChild, Inner = Outer): { box: HTMLElement; router: ReturnType<typeof createRouter> } {
  const box = document.createElement('div')
  const router = createRouter({
    mode: 'memory',
    routes: [
      {
        path: '/',
        component: Outer as ComponentFn,
        children: [
          { path: 'one', component: Inner as ComponentFn, children: [{ path: 'page', component: (() => jsx('b', { children: 'page' })) as ComponentFn }] },
          { path: 'two', component: (() => jsx('b', { children: 'two' })) as ComponentFn },
        ],
      },
      { path: '*', component: () => null },
    ],
    url: '/one/page',
  })
  const stop = mount(jsx(RouterProvider, { router, children: jsx(RouterView, {}) }) as never, box)
  end = () => {
    stop()
    router.destroy()
  }

  return { box, router }
}

describe('a RouterView in a component of React', () => {
  it('shows the next record, also after the component has run again', async () => {
    const setters: ((n: number) => void)[] = []
    const { box, router } = start(() => {
      const [n, setN] = useState(0)
      setters.push(setN)

      return jsxs('section', { children: [`${n} `, jsx(RouterView, {})] })
    })
    await wait()
    expect(box.textContent).toBe('0 0 page')
    setters[0]!(1)
    await wait()
    expect(box.textContent).toBe('1 0 page')
    await router.push('/two')
    await wait()
    expect(box.textContent).toBe('1 two')
  })

  it('taken away and shown again, and two beside each other', async () => {
    let show: (count: number) => void = () => {}
    const Root = (): VNodeChild => {
      const [count, setCount] = useState(1)
      show = setCount

      return jsx('main', { children: Array.from({ length: count }, (_, i) => jsx('div', { children: jsx(RouterView, {}) }, i)) })
    }
    const { box } = start(Root, () => jsx('i', { children: jsx(RouterView, {}) }))
    await wait()
    expect(box.textContent).toBe('page')
    show(0)
    await wait()
    expect(box.textContent).toBe('')
    show(1)
    await wait()
    expect(box.textContent).toBe('page')
    show(2)
    await wait()
    expect(box.textContent).toBe('pagepage')
  })
})
