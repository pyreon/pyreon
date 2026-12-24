/**
 * `resetScope('user')` and a page that a guard refused with `notFound()`
 * (`guardNotFound`): the next user is asked anew, and a guard that resets says
 * where to go, also on the not-found page's own steps.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardNotFoundPages } from '../guard-not-found'
import { createRouter, hydrateLoaderData, notFound, RouterProvider, RouterView, serverData } from '../index'
import type { RouteRecord, RouterInstance } from '../types'

let undo: (() => void)[] = []

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  window.history.replaceState(null, '', '/')
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0))
}

const make = (url: string, children: RouteRecord[]): RouterInstance => {
  window.history.replaceState(null, '', url)
  const layout = { path: '/', component: () => h(RouterView, null), notFoundComponent: () => 'not found', children }

  return createRouter({ mode: 'history', guardNotFound: guardNotFoundPages(), routes: [layout] }) as unknown as RouterInstance
}

function show(router: RouterInstance): () => string {
  const el = document.createElement('div')
  undo.push(mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el))

  return () => el.textContent!
}

describe('a refused page and resetScope', () => {
  it('asks the guard for the next user, and shows the page when it approves', async () => {
    let user = 'Ada'
    const asked: string[] = []
    const refusals: unknown[] = []
    const beforeEnter = (): true => {
      asked.push(user)
      refusals.push(router._guardNotFound)
      if (user === 'Ada') throw notFound()

      return true
    }
    const router = make('/admin', [{ path: 'admin', component: () => 'admin', beforeEnter }])
    // The server refused the page: the browser takes its answer and asks no guard.
    hydrateLoaderData(router, { __pyreonNotFound: '/' })
    const text = show(router)
    await settle()
    expect(text()).toBe('not found')
    expect(asked).toEqual([])

    user = 'Grace'
    await resetScope('user', { tabs: false })
    await settle()
    expect(asked).toEqual(['Grace'])
    // Nothing of the old answer is left when the guard is asked.
    expect(refusals).toEqual([undefined])
    expect(text()).toBe('admin')
  })

  for (const first of [true, false]) {
    it(`follows the redirect of a guard that resets on the not-found page (${first ? 'the first page' : 'a push'})`, async () => {
      const refuse = (): never => {
        throw notFound()
      }
      const router = make(first ? '/secret' : '/home', [
        { path: 'home', component: () => 'home' },
        { path: 'login', component: () => 'login' },
        { path: 'secret', component: () => 'secret', middleware: refuse },
      ])
      let resets = 0
      router.beforeEach(async (to) => {
        if (to.path !== '/secret') return true
        resets++
        await resetScope('user', { tabs: false })

        return '/login'
      })
      const text = show(router)
      await settle()
      if (!first) expect(await router.push('/secret')).toBe('committed')
      await settle()
      expect(window.location.pathname).toBe('/login')
      expect(text()).toBe('login')
      expect(resets).toBe(1)
    })
  }
})

describe('a refused page with middleware on the server', () => {
  it('asks the server when the guard approves it: the not-found page at its address was not the page', async () => {
    let allowed = false
    const beforeEnter = (): true => {
      if (!allowed) throw notFound()

      return true
    }
    const asked = vi.fn(async () => Response.json({ redirect: { to: '/login', status: 302 } }))
    vi.stubGlobal('fetch', asked)
    undo.push(() => vi.unstubAllGlobals())
    const router = make('/home', [
      { path: 'home', component: () => 'home' },
      { path: 'login', component: () => 'login' },
      { path: 'staff', component: () => 'staff', beforeEnter, hasServerMiddleware: true, serverData: serverData() },
    ])
    const text = show(router)
    await settle()
    await router.push('/staff')
    expect(text()).toBe('not found')
    expect(window.location.pathname).toBe('/staff')
    expect(asked).not.toHaveBeenCalled()
    allowed = true
    await router.push('/staff')
    expect(asked).toHaveBeenCalledOnce()
    expect(text()).toBe('login')
  })
})
