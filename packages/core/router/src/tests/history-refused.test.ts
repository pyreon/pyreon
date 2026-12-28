/**
 * The browser refuses a history write (Safari: 100 in 10 seconds): the app
 * goes on, and the address follows with the next accepted write (#5464).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter } from '../index'
import type { Router } from '../types'

const page = () => null

const routes = [
  { path: '/', component: page },
  { path: '/b', component: page },
  { path: '/c', component: page },
]

const routers: Router[] = []
let allow = () => {}

/** `drop`: Chrome's way, no error and no entry. */
function refuse(how: 'throw' | 'drop' = 'throw'): void {
  const { pushState, replaceState } = history
  history.pushState = history.replaceState = () => {
    if (how === 'throw') throw new DOMException('Attempt to use history.pushState() more than 100 times per 10 seconds', 'SecurityError')
  }
  allow = () => Object.assign(history, { pushState, replaceState })
}

const create = (mode: 'history' | 'hash') => {
  const router = createRouter({ routes, mode })
  routers.push(router)

  return router
}

const address = (mode: string) => (mode === 'hash' ? location.hash.slice(1) || '/' : location.pathname)
const index = () => (history.state as { __pyreonIdx?: number } | null)?.__pyreonIdx

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  history.replaceState(null, '', '/')
})

afterEach(() => {
  allow()
  allow = () => {}
  for (const r of routers.splice(0)) r.destroy()
  vi.restoreAllMocks()
})

describe.each(['history', 'hash'] as const)('%s mode', (mode) => {
  it('createRouter returns, and the router works', async () => {
    refuse()
    const router = create(mode)
    allow()
    expect(await router.push('/b')).toBe('committed')
    expect(address(mode)).toBe('/b')
  })

  it.each([
    ['push', 'throw'],
    ['replace', 'throw'],
    ['push', 'drop'],
    ['replace', 'drop'],
  ] as const)('%s commits when the browser answers with %s; the next write puts the address right', async (method, how) => {
    const router = create(mode)
    const after = vi.fn()
    router.afterEach(after)
    await router.push('/c')
    refuse(how)
    expect(await router[method]('/b')).toBe('committed')
    expect(router.currentRoute().path).toBe('/b')
    expect(after).toHaveBeenCalledTimes(2)
    expect(router.pending()).toBe(false)
    expect(address(mode)).toBe('/c')
    allow()
    await router.replace('/b?x=1')
    expect(address(mode)).toContain('/b')
    // The refused push has no entry, so it is not counted.
    expect(index()).toBe(1)
    await router.push('/c')
    expect(index()).toBe(2)
  })
})

it('a cancelled Back that cannot be written back: the app stays, no error', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const router = create('history')
  await router.push('/b')
  router.beforeEach((to) => to.path !== '/c')
  // An entry the router did not write, so the address is restored by a write.
  history.replaceState(null, '', '/c')
  refuse()
  window.dispatchEvent(new PopStateEvent('popstate'))
  await new Promise((r) => setTimeout(r, 5))
  expect(router.currentRoute().path).toBe('/b')
  expect(errors).not.toHaveBeenCalled()
  allow()
  await router.replace('/b')
  expect(location.pathname).toBe('/b')
})

it('a createRouter that throws leaves no listener behind', () => {
  const add = [vi.spyOn(window, 'addEventListener'), vi.spyOn(document, 'addEventListener')]
  const replaceState = history.replaceState
  history.replaceState = () => {
    throw new Error('something else')
  }
  allow = () => {
    history.replaceState = replaceState
  }
  expect(() => create('history')).toThrow('something else')
  for (const spy of add) expect(spy).not.toHaveBeenCalled()
})
