/**
 * Two navigations in a row, the first without `await`: only the newest one counts, for a route that needs nothing
 * loaded as for one with a loader or a guard. The page that was overtaken is not rendered and leaves no history entry.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import type { Router, RouteRecord } from '../index'
import { createRouter, RouterProvider, RouterView } from '../index'

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

let leave: (() => void) | undefined
afterEach(() => leave?.())

/** On `/signin`, with the pages that were rendered so far, in order. */
async function onSignIn(home: Partial<RouteRecord>): Promise<{ router: Router; rendered: string[]; added: () => number }> {
  window.history.replaceState(null, '', '/signin')
  const rendered: string[] = []
  const page = (name: string) => () => {
    rendered.push(name)

    return h('p', null, name)
  }
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/', component: page('home'), ...home },
      { path: '/signin', component: page('signin') },
      { path: '/other', component: page('other') },
    ],
  })
  const el = document.createElement('div')
  document.body.append(el)
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  leave = () => {
    unmount()
    router.destroy()
    el.remove()
  }
  await settle()
  const before = window.history.length

  return { router, rendered, added: () => window.history.length - before }
}

const HOMES: Record<string, Partial<RouteRecord>> = {
  'needs nothing loaded': {},
  'has a loader': { loader: () => settle() },
  'has an async guard': { beforeEnter: () => settle().then(() => true) },
}

describe.each(Object.entries(HOMES))('a push() to a route that %s, overtaken by the next', (_name, home) => {
  it('is not shown, leaves no history entry, and says so', async () => {
    const { router, rendered, added } = await onSignIn(home)
    const first = router.push('/')
    expect(await router.push('/other')).toBe('committed')
    expect(await first).toBe('superseded')
    await settle()
    expect(rendered).toEqual(['signin', 'other'])
    expect(router.currentRoute().path).toBe('/other')
    expect(added()).toBe(1)
  })

  it('back to the page it came from: that page stays as it is', async () => {
    const { router, rendered } = await onSignIn(home)
    void router.push('/')
    await router.push('/signin')
    await settle()
    expect(rendered).toEqual(['signin'])
  })

  it('with `await` before each, both are shown', async () => {
    const { router, rendered, added } = await onSignIn(home)
    await router.push('/')
    await router.push('/signin')
    expect(rendered).toEqual(['signin', 'home', 'signin'])
    expect(added()).toBe(2)
  })
})
