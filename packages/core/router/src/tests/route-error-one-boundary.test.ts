/**
 * A page that opens with a navigation fails in two places. The error page of its route shows it, or the boundary in the
 * page, and the layout around it stays.
 */
import { ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { computed, setErrorHandler, signal } from '@pyreon/reactivity'
import { _bindText, _tpl, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView } from '../index'
import { setActiveRouter } from '../router'
import type { RouteRecord } from '../types'

const user = signal<{ name: string; age: number } | null>(null)

/** `<p>{read()}</p>`, as the compiler writes it. */
const text = (read: ReturnType<typeof computed>) =>
  _tpl('<p> </p>', (root) => _bindText(read, root.firstChild as Text)) as unknown as VNodeChild

const Profile = (): VNodeChild => {
  const name = computed(() => user()!.name)
  const age = computed(() => user()!.age)

  return h('section', null, text(name), text(age))
}

const Failed = (): VNodeChild => h('b', null, 'page failed')

const ROUTES: Record<string, RouteRecord> = {
  'the error page of the route': { path: '/profile', component: Profile, errorComponent: Failed },
  'a boundary in the page': { path: '/profile', component: () => h(ErrorBoundary, { fallback: Failed }, h(Profile, null)) },
}

let host: HTMLElement
let stop: () => void
let told: string[]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  told = []
  user.set(null)
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  stop()
  setActiveRouter(null)
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  host.remove()
})

describe.each(Object.keys(ROUTES))('%s', (name) => {
  it('shows it, and the menu of the layout stays', async () => {
    const router = createRouter({ routes: [{ path: '/', component: () => h('i', null, 'home') }, ROUTES[name]!], url: '/' })
    const layout = h(ErrorBoundary, { fallback: () => 'everything failed' }, h('nav', null, 'menu'), h(RouterView, {}))
    stop = mount(h(RouterProvider, { router }, layout), host)
    expect(host.textContent).toBe('menuhome')
    await router.push('/profile')
    expect(host.textContent).toBe('menupage failed')
    // The second one is of a computed: the error handler hears of it.
    expect(told).toEqual(["Cannot read properties of null (reading 'age')"])
    await router.push('/')
    expect(host.textContent).toBe('menuhome')
    user.set({ name: 'Ann', age: 7 })
    await router.push('/profile')
    expect(host.textContent).toBe('menuAnn7')
    expect(told).toHaveLength(1)
  })
})
