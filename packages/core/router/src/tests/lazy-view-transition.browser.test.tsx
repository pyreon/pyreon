/**
 * Real-Chromium lock for a view transition to a page whose code is loaded on
 * demand. happy-dom has no `document.startViewTransition`. The browser takes its
 * picture of the new page when the callback of the transition is over, so the page
 * has to be there by then: neither an empty place nor the old page.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, lazy, RouterProvider, RouterView } from '../index'
import { setActiveRouter } from '../router'

describe('a view transition to a lazy page (real Chromium)', () => {
  let host: HTMLElement
  let stop: () => void
  let router: ReturnType<typeof createRouter>
  let arrive: () => void
  const start = Document.prototype.startViewTransition
  /** What stands in the view when the browser takes the old picture, and when it takes the new one. */
  let pictures: string[]

  beforeEach(() => {
    pictures = []
    host = document.createElement('div')
    document.body.append(host)
    vi.spyOn(document, 'startViewTransition').mockImplementation(function (update) {
      return start.call(document, async () => {
        pictures.push(host.textContent ?? '')
        await (update as () => unknown)()
        pictures.push(host.textContent ?? '')
      })
    })
  })
  afterEach(() => {
    stop()
    router.destroy()
    host.remove()
    history.replaceState(null, '', location.pathname + location.search)
    setActiveRouter(null)
    vi.restoreAllMocks()
  })

  async function open(options?: Parameters<typeof lazy>[1]) {
    const code = new Promise<void>((resolve) => {
      arrive = resolve
    })
    const Detail = lazy(async () => {
      await code

      return () => h('h1', null, 'Detail')
    }, options)
    router = createRouter({
      routes: [
        { path: '/', component: () => h('h1', null, 'Home') },
        { path: '/detail', component: Detail, loader: async () => 'data' },
      ],
      // Memory mode has no view transitions: they are for the whole document.
      mode: 'hash',
      viewTransition: true,
    })
    await router.isReady()
    stop = mount(h(RouterProvider, { router }, h(RouterView, null)), host)
    expect(host.textContent).toBe('Home')
  }

  it('starts once, when the code is there, and goes from the old page to the new one', async () => {
    await open()
    const done = router.push('/detail')
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(document.startViewTransition).not.toHaveBeenCalled()
    expect(host.textContent).toBe('Home')

    arrive()
    await done
    expect(host.textContent).toBe('Detail')
    expect(document.startViewTransition).toHaveBeenCalledTimes(1)
    expect(pictures).toEqual(['Home', 'Detail'])
  })

  it('with a `loading` component it goes to that one, and the page follows without a transition of its own', async () => {
    await open({ loading: () => h('i', null, 'Loading') })
    await router.push('/detail')
    expect(pictures).toEqual(['Home', 'Loading'])

    arrive()
    await vi.waitFor(() => expect(host.textContent).toBe('Detail'))
    expect(document.startViewTransition).toHaveBeenCalledTimes(1)
  })
})
