/**
 * Back after a history write the browser refused, in real Chromium, which
 * decides in what order the listeners of the window are called.
 */
import { _isRefused, _location, _onPopstate, _writeHistory } from '@pyreon/reactivity/internal'
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView } from '../index'

const start = location.href

afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState(null, '', start)
})

it('every listener reads the address of the entry Back went to, also one added before the refusal', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  // Back goes to a pushed entry, not to a replaced one. Every test file is a frame
  // of one page, and once a frame that pushed was removed, WebKit's Back gives a
  // replaced entry the address it had before.
  history.pushState(null, '', '?x=1')
  history.pushState(null, '', '?x=1')
  const seen: string[] = []

  let stop = () => {}

  const back = new Promise<void>((resolve) => {
    stop = _onPopstate(() => {
      seen.push(_location().search)
      resolve()
    })
  })
  vi.spyOn(history, 'replaceState').mockImplementation(() => {
    throw new DOMException('too often', 'SecurityError')
  })
  _writeHistory('replaceState', null, '?x=2')
  expect(_isRefused()).toBe(true)
  expect(_location().search).toBe('?x=2')
  history.back()
  await back
  stop()
  expect(seen).toEqual(['?x=1'])
  expect(_location().search).toBe('?x=1')
})

// A browser runs promises between two listeners of one event, so a router that
// listened first would build the page of the entry while the refused address counts.
// In hash mode no hash changes then, so the browser sends no `hashchange`.
it.each(['history', 'hash'] as const)('%s mode: Back to an entry with the same address shows its page', async (mode) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const reads: string[] = []

  const A = () => {
    reads.push(_location().search + _location().hash)

    return h('p', null, 'A')
  }
  history.replaceState(null, '', '/a')
  const router = createRouter({
    mode,
    routes: [
      { path: '/a', component: A },
      { path: '/b', component: () => h('p', null, 'B') },
    ],
  })
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
  await router.push('/a')
  await vi.waitFor(() => expect(el.textContent).toBe('A'))
  history.pushState({ __pyreonIdx: (history.state?.__pyreonIdx ?? 0) + 1 }, '', location.href)
  const refused = vi.spyOn(history, 'pushState').mockImplementation(() => {
    throw new DOMException('too often', 'SecurityError')
  })
  expect(await router.push('/b?q=7')).toBe('committed')
  await vi.waitFor(() => expect(el.textContent).toBe('B'))
  refused.mockRestore()
  reads.length = 0
  history.back()
  await vi.waitFor(() => expect(el.textContent).toBe('A'))
  expect(reads).toEqual([mode === 'hash' ? '#/a' : ''])
  expect(router.currentRoute().path).toBe('/a')
  unmount()
  router.destroy()
})

// The router writes a path as it was asked for, the browser gives it back encoded.
describe.each([
  ['plain', 'a', 'b'],
  ['with a space', 'a 1', 'b 1'],
  ['with an umlaut', 'ä', 'ö'],
])('Back and Forward in hash mode, names %s', (_names, a, b) => {
  const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true))
  const index = () => (history.state as { __pyreonIdx?: number } | null)?.__pyreonIdx
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
  const shown = (router: { currentRoute: () => { params: Record<string, string> } }) => router.currentRoute().params.name

  /** The name in the address. */
  const inAddress = () => decodeURIComponent(location.hash).slice(2)

  /** At `b`, one step after `a`. */
  const open = async () => {
    history.replaceState(null, '', `#/${a}`)
    const router = createRouter({ mode: 'hash', routes: [{ path: '/:name', component: () => null }] })
    await router.push(`/${b}`)
    const told: string[] = []
    const events = new AbortController()
    for (const type of ['popstate', 'hashchange']) addEventListener(type, () => told.push(type), { signal: events.signal })

    return {
      router,
      told,
      close: () => {
        events.abort()
        router.destroy()
      },
    }
  }

  it('a browser tells of a step twice, and it is one navigation', async () => {
    const { router, told, close } = await open()
    const asked: unknown[] = []
    router.beforeEach((to) => void asked.push(to.params.name))
    history.back()
    await until(() => told.length === 2 && shown(router) === a)
    history.forward()
    await until(() => told.length === 4 && shown(router) === b)
    await wait(20)
    close()
    expect(told).toEqual(['popstate', 'hashchange', 'popstate', 'hashchange'])
    expect(asked).toEqual([a, b])
  })

  it.each([
    ['at once', () => false],
    ['later', () => wait(30).then(() => false)],
  ])('a guard that refuses the step %s: the app and the browser stay at the entry', async (_when, answer) => {
    const { router, told, close } = await open()
    const at = index()!
    const asked: unknown[] = []
    const allow = router.beforeEach(async (to) => {
      asked.push(to.params.name)

      return to.params.name === a ? await answer() : undefined
    })
    history.back()
    await until(() => told.length === 4)
    await wait(80)
    // There and back again, and no step after that.
    expect(told.length).toBe(4)
    expect(asked).toEqual([a])
    expect(index()).toBe(at)
    expect(inAddress()).toBe(b)
    expect(shown(router)).toBe(b)
    // And the next step is not taken for the one the router made itself.
    allow()
    history.back()
    await until(() => shown(router) === a)
    expect(inAddress()).toBe(a)
    close()
  })
})

describe.each(['history', 'hash'] as const)('%s mode: a step that a guard refuses', (mode) => {
  const [a, b, c] = ['ä', 'ö', 'ü']
  const url = (name: string) => (mode === 'hash' ? `#/${name}` : `/${name}`)
  const index = () => (history.state as { __pyreonIdx?: number } | null)?.__pyreonIdx
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
  const popped = () => new Promise<void>((done) => addEventListener('popstate', () => done(), { once: true }))

  /** At `ö`, one step after `ä`. */
  const open = async () => {
    history.replaceState(null, '', url(a))
    const router = createRouter({ mode, routes: [{ path: '/:name', component: () => null }] })
    await router.push(`/${b}`)

    return { router, at: () => [router.currentRoute().params.name, decodeURIComponent(location.href).slice(-2), index()] }
  }

  it('two at once, refused later: the browser goes back to the entry the app shows', async () => {
    const { router, at } = await open()
    await router.push(`/${c}`)
    const entry = index()!
    router.beforeEach(async () => {
      await wait(40)

      return false
    })
    for (const left of [1, 2]) {
      const step = popped()
      history.back()
      await step
      expect(index()).toBe(entry - left)
    }
    await wait(200)
    expect(at()).toEqual([c, `/${c}`, entry])
    router.destroy()
  })

  /** The steps, one after the other, before the guard answers, and then its answer. */
  const quickly = async (router: Awaited<ReturnType<typeof open>>['router'], ...steps: Array<'back' | 'forward'>) => {
    const refuse = router.beforeEach(async () => {
      await wait(60)

      return false
    })
    for (const step of steps) {
      const told = popped()
      history[step]()
      await told
    }
    await wait(250)
    refuse()
  }

  it('three at once, two of them to one address: the browser goes back to the entry the app shows', async () => {
    const { router, at } = await open()
    await router.push(`/${b}`)
    await router.push(`/${b}?x=1`)
    await router.push(`/${c}`)
    const entry = index()!
    await quickly(router, 'back', 'back', 'back')
    expect(at()).toEqual([c, `/${c}`, entry])
    // Every entry has the address it had.
    history.go(-2)
    await vi.waitFor(() => expect(at()).toEqual([b, `/${b}`, entry - 2]))
    router.destroy()
  })

  /** The app itself adds to the address of the entry, as `useUrlState` does. */
  const own = '?tab=2'
  const write = () => history.replaceState(history.state, '', url(b) + own)
  const address = () => decodeURIComponent(mode === 'hash' ? location.hash : location.pathname + location.search)

  it('what the app has written into the address stays', async () => {
    const { router } = await open()
    const entry = index()!
    write()
    await quickly(router, 'back')
    expect([address(), index()]).toEqual([url(b) + own, entry])
    await quickly(router, 'back', 'forward')
    expect([address(), index()]).toEqual([url(b) + own, entry])
    router.destroy()
  })

  /** The browser refuses the address `/ü` for the entry on screen. */
  const refuseAddress = async (router: Awaited<ReturnType<typeof open>>['router']) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const refused = vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw new DOMException('too often', 'SecurityError')
    })
    await router.replace(`/${c}`)
    refused.mockRestore()
  }

  it('after an address that was refused, and a step that was not: the address of the entry stays', async () => {
    const { router, at } = await open()
    history.replaceState(history.state, '', `${url(b)}#part`)
    const entry = index()!
    await refuseAddress(router)
    history.back()
    await vi.waitFor(() => expect(at()[0]).toBe(a))
    history.forward()
    await vi.waitFor(() => expect(index()).toBe(entry))
    await wait(20)
    await quickly(router, 'back')
    expect([decodeURIComponent(location.href).endsWith(`${url(b)}#part`), index()]).toEqual([true, entry])
    router.destroy()
  })

  it('after the browser refused an address: the entry gets the address of the app', async () => {
    const { router, at } = await open()
    const entry = index()!
    await refuseAddress(router)
    expect(at()).toEqual([c, `/${b}`, entry])
    router.beforeEach(() => false)
    history.back()
    await wait(100)
    expect(at()).toEqual([c, `/${c}`, entry])
    router.destroy()
  })
})
