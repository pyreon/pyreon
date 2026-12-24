/**
 * The page of a guard's `notFound()` (`guardNotFound`) when the answer for the
 * same address changes, and whose turn it is when a step says to go elsewhere
 * while another navigation starts.
 */
import { h, onUnmount } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardNotFoundPages } from '../guard-not-found'
import { createRouter, hydrateLoaderData, notFound, redirect, RouterProvider, RouterView, useLoaderData } from '../index'
import type { RouteRecord, RouterInstance } from '../types'

let undo: (() => void)[] = []

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0))
}

const make = (url: string, routes: RouteRecord[]): RouterInstance => {
  window.history.replaceState(null, '', url)

  return createRouter({ mode: 'history', guardNotFound: guardNotFoundPages(), routes }) as unknown as RouterInstance
}

function show(router: RouterInstance): () => string {
  const el = document.createElement('div')
  undo.push(mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el))

  return () => el.textContent!
}

describe('the same address, asked again', () => {
  /** `/lay/x` below a layout with its own not-found page. `refuses` says which guard throws. */
  const open = () => {
    const state = { refuses: 'nobody', left: 0 }
    const ask = (who: string) => (): true => {
      if (state.refuses === who) throw notFound()

      return true
    }
    const Lay = () => {
      onUnmount(() => void state.left++)

      return h('section', null, 'lay ', h(RouterView, null))
    }
    const router = make('/', [
      {
        path: '/',
        component: () => h(RouterView, null),
        notFoundComponent: () => 'nothing here',
        children: [
          { path: '', component: () => 'home' },
          {
            path: 'lay',
            component: Lay,
            beforeEnter: ask('lay'),
            notFoundComponent: () => 'not found',
            children: [{ path: 'x', component: () => 'x', beforeEnter: ask('x') }],
          },
        ],
      },
    ])

    return { state, router, text: show(router) }
  }

  it('shows the page of the guard that refuses now, without the layout it refuses', async () => {
    const { state, router, text } = open()
    await settle()
    state.refuses = 'x'
    expect(await router.push('/lay/x')).toBe('committed')
    expect(text()).toBe('lay not found')
    state.refuses = 'lay'
    expect(await router.push('/lay/x')).toBe('committed')
    expect(text()).toBe('nothing here')
  })

  it('shows the page itself once every guard lets it through, and the other way round', async () => {
    const { state, router, text } = open()
    await settle()
    state.refuses = 'x'
    await router.push('/lay/x')
    state.refuses = 'nobody'
    await router.push('/lay/x')
    expect(text()).toBe('lay x')
    state.refuses = 'lay'
    await router.push('/lay/x')
    expect(text()).toBe('nothing here')
  })

  it('keeps the layout on the page when the same guard refuses again', async () => {
    const { state, router, text } = open()
    await settle()
    state.refuses = 'x'
    await router.push('/lay/x')
    await router.push('/lay/x')
    expect(text()).toBe('lay not found')
    expect(state.left).toBe(0)
  })

  it("stays refused after resetScope('test')", async () => {
    const { state, router, text } = open()
    await settle()
    state.refuses = 'x'
    await router.push('/lay/x')
    await resetScope('test')
    await settle()
    expect(text()).toBe('lay not found')
  })

  it("stays not found after resetScope('test') when its loader said so", async () => {
    const Gone = () => {
      const data = useLoaderData()

      return () => `the page: ${String(data())}`
    }
    const router = make('/', [
      {
        path: '/',
        component: () => h(RouterView, null),
        notFoundComponent: () => 'not found',
        children: [{ path: 'gone', component: Gone, loader: () => notFound() }],
      },
    ])
    const text = show(router)
    await settle()
    await router.push('/gone')
    expect(text()).toBe('not found')
    await resetScope('test')
    await settle()
    expect(text()).toBe('not found')
  })
})

describe('a step says to go elsewhere, and another navigation starts in that moment', () => {
  // How many steps of the microtask queue lie between the two: none, and every number the pipeline can take.
  const steps = Array.from({ length: 16 }, (_, n) => n)
  const page = (path: string): RouteRecord => ({ path, component: () => path })

  /** What the visitor ends up on, for each distance. `begin` starts the navigation whose step answers. */
  const land = async (secret: Partial<RouteRecord>, answers: (() => void)[], isFirst: boolean): Promise<string[]> => {
    const ends: string[] = []
    for (const n of steps) {
      const router = make(isFirst ? '/secret' : '/', [page('/'), page('/login'), page('/other'), { ...page('/secret'), ...secret }])
      const text = show(router)
      if (!isFirst) {
        await settle()
        void router.push('/secret')
      }
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      answers.pop()!()
      for (let i = 0; i < n; i++) await Promise.resolve()
      void router.push('/other')
      await settle()
      ends.push(text())
      router.destroy()
    }

    return ends
  }

  it.each([
    ['a guard, on a push', 'beforeEnter', false],
    ['a guard, on the first page', 'beforeEnter', true],
    ['a middleware, on a push', 'middleware', false],
    ['a middleware, on the first page', 'middleware', true],
    ['a loader, on a push', 'loader', false],
  ] as const)('%s: the newer navigation wins', async (_name, step, isFirst) => {
    const answers: (() => void)[] = []
    const run = async (): Promise<string> => {
      await new Promise<void>((resolve) => answers.push(resolve))
      if (step === 'loader') redirect('/login')

      return '/login'
    }
    expect(await land({ [step]: run }, answers, isFirst)).toEqual(steps.map(() => '/other'))
  })
})

describe("a page whose loader answered notFound(), as the browser takes it over", () => {
  it('has the data of its layouts, also when a guard has yet to be asked', async () => {
    const load = vi.fn(async () => 'loaded again')
    const lay: RouteRecord = {
      path: '/lay',
      component: () => h(RouterView, null),
      notFoundComponent: () => 'not found',
      loader: load,
      children: [{ path: 'x', component: () => 'x', beforeEnter: async () => true }],
    }
    const router = make('/lay/x', [lay])
    expect(hydrateLoaderData(router, { __pyreonNotFound: true, '/lay': 'of the server' })).toBe(true)
    expect(router._loaderData.get(lay)).toBe('of the server')
  })
})
