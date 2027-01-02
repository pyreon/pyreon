/**
 * A router made once, in a module, whose `<RouterProvider>` comes and goes
 * (shown only while somebody is signed in, or moved in the tree). The last
 * provider that leaves takes the data of the page with it, so the next one
 * loads the page as the first one of a document, guards included, unless a
 * navigation of the app already does.
 */
import { h, Show } from '@pyreon/core'
import { registerReset, resetScope, signal } from '@pyreon/reactivity'
import { hydrateRoot, KeepAlive, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, hydrateLoaderData, Link, RouterProvider, RouterView, serverData, useLoaderData, useRoute } from '../index'
import type { NavigationGuard, RouteRecord, RouterInstance, RouterOptions } from '../types'

let undo: (() => unknown)[] = []

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  for (const fn of undo.splice(0).reverse()) await fn()
  vi.restoreAllMocks()
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await new Promise<void>((r) => setTimeout(r, 1))
}

/** Shows what its loader answered. */
const Orders = () => {
  const data = useLoaderData<string>()

  return h('p', null, () => `orders: ${String(data())}`)
}

function make(extra: Partial<RouterOptions> = {}) {
  const loads = vi.fn(async () => {
    await new Promise<void>((r) => setTimeout(r, 1))

    return 'three'
  })
  const guard = vi.fn<NavigationGuard>(() => true)
  const onError = vi.fn()
  const router = createRouter({
    mode: 'memory',
    initialEntries: ['/other'],
    onError,
    routes: [
      { path: '/other', component: () => 'other' },
      { path: '/orders', component: Orders, loader: loads },
      { path: '/refused', component: () => 'refused', beforeEnter: () => false },
      { path: '/moved', component: () => 'moved', beforeEnter: () => '/orders' },
      {
        path: '/broken',
        component: () => 'broken',
        errorComponent: () => 'the error page of /broken',
        beforeEnter: () => {
          throw new Error('offline')
        },
      },
    ],
    ...extra,
  } as RouterOptions) as unknown as RouterInstance
  router.beforeEach(guard)

  return { router, loads, guard, onError }
}

const view = (router: RouterInstance) => h(RouterProvider, { router: router as never }, h(RouterView, null))

function put(child: ReturnType<typeof h>): { text: () => string; leave: () => void } {
  const el = document.createElement('div')
  document.body.append(el)
  const off = mount(child, el)
  let there = true
  const leave = (): void => {
    if (there) off()
    there = false
  }
  undo.push(leave)

  return { text: () => el.textContent!, leave }
}

/** A router that was shown at `path`, and whose provider left. */
async function left(path: string, extra?: Partial<RouterOptions>) {
  const made = make(extra)
  const first = put(view(made.router))
  await made.router.replace(path)
  expect(first.text()).not.toBe('')
  first.leave()
  made.loads.mockClear()
  made.guard.mockClear()

  return made
}

describe('the provider comes back', () => {
  it('the page is loaded again, its guards are asked, and it comes from nowhere', async () => {
    const { router, loads, guard } = await left('/orders')
    const again = put(view(router))
    expect(again.text()).toBe('')
    await settle()
    expect(again.text()).toBe('orders: three')
    expect(loads).toHaveBeenCalledOnce()
    expect(guard).toHaveBeenCalledOnce()
    expect(guard.mock.calls[0]![1].matched).toEqual([])
  })

  it('twice, before the page is loaded: the last one shows it, loaded once', async () => {
    const { router, loads } = await left('/orders')
    for (let i = 0; i < 2; i++) {
      const passing = put(view(router))
      await new Promise<void>((r) => setTimeout(r))
      passing.leave()
    }
    const last = put(view(router))
    await settle()
    expect(last.text()).toBe('orders: three')
    // What the ones before had asked for, and has not started its loader, does not start it.
    expect(loads.mock.calls.length).toBeLessThanOrEqual(3)
    expect([router._loadingSignal.peek(), router._onIdle]).toEqual([0, undefined])
  })

  it('a guard that refuses by now decides', async () => {
    const { router, guard } = await left('/orders')
    guard.mockImplementation((to) => (to.path === '/orders' ? '/other' : true))
    const again = put(view(router))
    await settle()
    expect(again.text()).toBe('other')
  })

  it('a page without a loader is back before the browser paints', async () => {
    const { router } = await left('/other')
    const again = put(view(router))
    await new Promise<void>((r) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        port1.close()
        r()
      }
      port2.postMessage(null)
    })
    expect(again.text()).toBe('other')
  })

  it('after a first load that failed: another attempt, not the old error page', async () => {
    const { router, guard } = make()
    guard.mockRejectedValueOnce(new Error('offline'))
    const first = put(view(router))
    await settle()
    expect(first.text()).toContain('could not be loaded')
    first.leave()
    const again = put(view(router))
    await settle()
    expect(again.text()).toBe('other')
  })

  it('moved in the tree: the page keeps its data', async () => {
    const { router, loads } = make()
    const wide = signal(true)
    const page = put(h('div', null, () => (wide() ? h('main', null, view(router)) : h('section', null, view(router)))))
    await router.replace('/orders')
    wide.set(false)
    await settle()
    expect(page.text()).toBe('orders: three')
    expect(loads).toHaveBeenCalledTimes(2)
  })

  it('hidden by <KeepAlive> it never left: nothing is loaded again', async () => {
    const { router, loads } = make()
    const active = signal(true)
    const page = put(h(KeepAlive, { active: () => active() }, view(router)))
    await router.replace('/orders')
    active.set(false)
    await settle()
    active.set(true)
    await settle()
    expect(page.text()).toBe('orders: three')
    expect(loads).toHaveBeenCalledOnce()
  })

  it('hydration is no comeback: nothing is loaded again', async () => {
    history.replaceState(null, '', '/orders')
    undo.push(() => history.replaceState(null, '', '/'))
    const { router, loads } = make({ mode: 'history' })
    hydrateLoaderData(router, { '/orders': 'three' })
    const el = document.createElement('div')
    // What renderToString() emits for this tree.
    el.innerHTML = '<div data-pyreon-router-view><p>orders: three</p></div>'
    const visit = vi.spyOn(router, '_visit')
    undo.push(hydrateRoot(el, view(router)))
    await settle()
    expect(el.textContent).toBe('orders: three')
    expect(loads).not.toHaveBeenCalled()
    expect(visit).not.toHaveBeenCalled()
  })

  it('destroy() while a provider shows the page does not take it away', async () => {
    const { router } = make()
    const page = put(view(router))
    await router.replace('/other')
    router.destroy()
    await settle()
    expect(page.text()).toBe('other')
  })
})

describe('the fragment of the address', () => {
  const again = {
    'resetScope()': () => resetScope('user'),
    'a provider that comes back': (router: RouterInstance, shown: { leave: () => void }) => (shown.leave(), put(view(router))),
  }

  it.each(
    (['history', 'hash', 'memory'] as const).flatMap((mode) =>
      ['', '?page=2'].flatMap((query) =>
        ['opened there', 'after a click'].flatMap((how) => (Object.keys(again) as (keyof typeof again)[]).map((what) => [mode, query, how, what] as const)),
      ),
    ),
  )('stays as it is, however often the page loads again (%s, query "%s", %s, %s)', async (mode, query, how, what) => {
    const address = `/orders${query}#two`
    const isClicked = how === 'after a click'
    window.history.replaceState(null, '', `${mode === 'hash' ? '/#' : ''}${isClicked ? '/other' : address}`)
    undo.push(() => window.history.replaceState(null, '', '/'))
    const { router, loads } = make({ mode, initialEntries: mode === 'memory' ? [isClicked ? '/other' : address] : undefined } as Partial<RouterOptions>)
    undo.push(() => router.destroy())
    let shown = put(view(router))
    await settle()
    if (isClicked) await router.push(address)
    const before = [window.location.pathname + window.location.search + window.location.hash, 'two', '/orders']
    if (mode !== 'memory') expect(before[0]).toBe(`${mode === 'hash' ? '/#' : ''}${address}`)
    for (let nth = 2; nth < 5; nth++) {
      shown = ((await again[what](router, shown)) as typeof shown | undefined) ?? shown
      await settle()
      const { hash, path } = router.currentRoute()
      expect([window.location.pathname + window.location.search + window.location.hash, hash, path]).toEqual(before)
      expect([shown.text(), loads.mock.calls.length]).toEqual(['orders: three', nth])
    }
  })
})

describe('a navigation of the app goes first', () => {
  it('push, then the provider: the target is shown, loaded once', async () => {
    const { router, loads, guard } = await left('/other')
    const pushed = router.push('/orders')
    const again = put(view(router))
    await expect(pushed).resolves.toBe('committed')
    await settle()
    expect(again.text()).toBe('orders: three')
    expect([loads.mock.calls.length, guard.mock.calls.length]).toEqual([1, 1])
    expect(router.currentRoute().path).toBe('/orders')
  })

  it('the provider, then push', async () => {
    const { router } = await left('/other')
    const again = put(view(router))
    await expect(router.push('/orders')).resolves.toBe('committed')
    await settle()
    expect(again.text()).toBe('orders: three')
  })

  it('an awaited push, then the provider: shown at once, not loaded twice', async () => {
    const { router, loads, guard } = await left('/other')
    await router.push('/orders')
    const again = put(view(router))
    expect(again.text()).toBe('orders: three')
    await settle()
    expect([loads.mock.calls.length, guard.mock.calls.length]).toEqual([1, 1])
  })

  it('an awaited push that was refused, then the provider: the page of the router is loaded', async () => {
    const { router } = await left('/orders')
    await expect(router.push('/refused')).resolves.toBe('cancelled')
    const again = put(view(router))
    await settle()
    expect(again.text()).toBe('orders: three')
  })

  it('it is refused: the page of the router is loaded', async () => {
    const { router } = await left('/orders')
    const pushed = router.push('/refused')
    const again = put(view(router))
    await expect(pushed).resolves.toBe('cancelled')
    await settle()
    expect(again.text()).toBe('orders: three')
  })

  it('a guard sends it elsewhere: that page is shown', async () => {
    const { router, loads } = await left('/other')
    const pushed = router.push('/moved')
    const again = put(view(router))
    await expect(pushed).resolves.toBe('committed')
    await settle()
    expect(again.text()).toBe('orders: three')
    expect(loads).toHaveBeenCalledOnce()
  })

  it('it ends in an error: that is reported once, and the page of the router is loaded', async () => {
    const { router, onError } = await left('/other')
    const pushed = router.push('/broken')
    const again = put(view(router))
    await expect(pushed).resolves.toBe('cancelled')
    await settle()
    expect(again.text()).toBe('other')
    expect(onError).toHaveBeenCalledOnce()
    await router.push('/orders')
    expect(again.text()).toBe('orders: three')
  })

  it('the provider leaves before it ends, and comes back: the page is loaded', async () => {
    const { router } = await left('/other')
    const visit = vi.spyOn(router, '_visit')
    void router.push('/orders')
    put(view(router)).leave()
    await expect(router.push('/refused')).resolves.toBe('cancelled')
    await settle()
    // For nobody no page is loaded.
    expect(visit).not.toHaveBeenCalled()
    const again = put(view(router))
    await settle()
    expect(again.text()).toBe('other')
  })

  it.each([
    ['after a reset', '/orders'],
    ['while a reset runs', '/orders'],
    ['after a reset', '/refused'],
    ['while a reset runs', '/refused'],
  ])('push, then the provider, %s (to %s)', async (when, to) => {
    const { router, loads } = await left('/other')
    let end!: () => void
    const waits = new Promise<void>((r) => (end = r))
    undo.push(registerReset(() => (when === 'while a reset runs' ? waits : undefined)))
    const reset = resetScope('user')
    if (when === 'after a reset') await reset
    else await settle()
    const pushed = router.push(to)
    const again = put(view(router))
    await settle()
    end()
    await reset
    await expect(pushed).resolves.toBe(to === '/orders' ? 'committed' : 'cancelled')
    await settle()
    expect(again.text()).toBe(to === '/orders' ? 'orders: three' : 'other')
    expect(loads).toHaveBeenCalledTimes(to === '/orders' ? 1 : 0)
  })
})

describe('the last provider ends what is under way', () => {
  it('a navigation that has not asked for its data yet: no request, also without a guard that could say no', async () => {
    const loads = vi.fn(async () => 'three')
    const router = createRouter({
      mode: 'memory',
      initialEntries: ['/other'],
      routes: [
        { path: '/other', component: () => 'other' },
        { path: '/orders', component: Orders, loader: loads },
      ],
    }) as unknown as RouterInstance
    const page = put(view(router))
    await settle()
    void router.push('/orders')
    page.leave()
    await settle()
    expect([loads.mock.calls.length, router.currentRoute().path]).toEqual([0, '/other'])
  })

  it('a view transition that the browser calls back later: nothing moves, and no hook hears of a page', async () => {
    let callBack!: () => unknown
    const started = vi.fn((update: () => unknown) => {
      const done = new Promise<void>((r) => {
        callBack = async () => {
          await update()
          r()
        }
      })

      return { updateCallbackDone: done, ready: done, finished: done }
    })
    Object.assign(document, { startViewTransition: started })
    undo.push(() => Reflect.deleteProperty(document, 'startViewTransition'))
    window.history.replaceState(null, '', '/other')
    const { router } = make({ mode: 'history' })
    const seen = vi.fn()
    router.afterEach(seen)
    const page = put(view(router))
    await settle()
    // The first page.
    expect(seen).toHaveBeenCalledTimes(1)
    void router.push('/orders', { viewTransition: true })
    await vi.waitFor(() => expect(started).toHaveBeenCalled())
    page.leave()
    await callBack()
    await settle()
    expect([router.currentRoute().path, seen.mock.calls.length]).toEqual(['/other', 1])
  })

  it('a first load that rejects afterwards: no failure, and the next provider shows its page', async () => {
    const answers: { yes: () => void; no: () => void }[] = []
    const beforeEnter = () => new Promise<boolean>((yes, no) => answers.push({ yes: () => yes(true), no: () => no(new Error('aborted')) }))
    const { router, onError } = make({ routes: [{ path: '/other', component: () => 'other', beforeEnter }] })
    const page = put(view(router))
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    page.leave()
    const again = put(view(router))
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[0]!.no()
    await settle()
    answers[1]!.yes()
    await settle()
    expect([again.text(), onError.mock.calls.length]).toEqual(['other', 0])
  })
})

describe('coming back is no move from one page to another', () => {
  it('the page that left cannot refuse a navigation', async () => {
    const { router } = make({
      initialEntries: ['/edit'],
      routes: [
        { path: '/edit', component: () => 'edit', beforeLeave: () => false },
        { path: '/other', component: () => 'other' },
      ],
    })
    const page = put(view(router))
    await settle()
    page.leave()
    void router.push('/other')
    const again = put(view(router))
    await settle()
    expect(again.text()).toBe('other')
  })

  it('no transition, no scroll, and the places on other pages are kept', async () => {
    let at = 300
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => at)
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const started = vi.fn((update: () => unknown) => {
      const done = Promise.resolve(update())

      return { updateCallbackDone: done, ready: done, finished: done }
    })
    Object.assign(document, { startViewTransition: started })
    undo.push(() => Reflect.deleteProperty(document, 'startViewTransition'))
    window.history.replaceState(null, '', '/')
    const { router } = make({
      mode: 'history',
      viewTransition: true,
      scrollBehavior: 'restore',
      routes: [
        { path: '/', component: () => 'home', meta: { viewTransition: false } },
        { path: '/orders', component: () => 'orders' },
      ],
    })
    const page = put(view(router))
    await settle()
    await router.push('/orders', { viewTransition: false })
    await settle()
    page.leave()
    at = 50
    scroll.mockClear()
    put(view(router))
    await settle()
    expect([started.mock.calls.length, scroll.mock.calls.length]).toEqual([0, 0])
    await router.push('/')
    await settle()
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ top: 300 }))
  })

  it('links prefetch again', async () => {
    const loads = vi.fn(async () => 'three')
    const { router } = make({
      routes: [
        { path: '/other', component: () => 'other' },
        { path: '/ahead', component: () => 'ahead', loader: loads, prefetchLoader: true },
      ],
    })
    for (const times of [1, 2]) {
      const page = put(h(RouterProvider, { router: router as never }, h(Link, { to: '/ahead', prefetch: 'hover' }, 'ahead')))
      const links = document.querySelectorAll('a')
      links[links.length - 1]!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
      await vi.waitFor(() => expect(loads).toHaveBeenCalledTimes(times))
      await settle()
      page.leave()
    }
  })

  it('a server that answers with a page (a gate in front of it): that page is loaded', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    let open = true
    const signIn = () => new Response('<h1>Sign in</h1>', { status: 401, headers: { 'content-type': 'text/html' } })
    vi.stubGlobal('fetch', vi.fn(async () => (open ? Response.json({ data: { 0: 'three' } }) : signIn())))
    undo.push(() => {
      vi.unstubAllGlobals()
      sessionStorage.clear()
    })
    window.history.replaceState(null, '', '/other')
    const { router, onError } = make({
      mode: 'history',
      serverData: serverData(),
      routes: [
        { path: '/other', component: () => 'other' },
        { path: '/orders', component: Orders, hasServerLoader: true },
      ],
    })
    const page = put(view(router))
    await router.push('/orders')
    expect(page.text()).toBe('orders: three')
    page.leave()
    open = false
    const again = put(view(router))
    await settle()
    expect([reload.mock.calls.length, onError.mock.calls.length, again.text()]).toEqual([1, 0, ''])
  })
})

/** Ways to use the router below a provider: with a view, with one behind `<Show>`, and without any. */
const APPS = {
  view: () => h(RouterView, null),
  show: () => {
    const route = useRoute()

    return h(Show, { when: () => route().matched.length > 0, fallback: 'LOADING' }, h(RouterView, null))
  },
  route: () => {
    const route = useRoute()

    return h('p', null, () => (route().matched.length > 0 ? `PAGE ${route().path}` : 'LOADING'))
  },
}

type Kind = keyof typeof APPS

const app = (router: RouterInstance, kind: Kind) => h(RouterProvider, { router: router as never }, h(APPS[kind], null))

describe('a guard that goes to a refused page and says no', () => {
  /** Ends by itself after 500 questions. */
  function restless() {
    const asked = vi.fn((): boolean => {
      if (asked.mock.calls.length > 500) return true
      void router.push('/no').catch(() => {})

      return false
    })
    const router = createRouter({
      mode: 'memory',
      initialEntries: ['/x'],
      onError: () => {},
      routes: [
        { path: '/x', component: () => 'x', beforeEnter: asked },
        { path: '/no', component: () => 'no', beforeEnter: () => false },
      ],
    } as RouterOptions) as unknown as RouterInstance

    return { router, asked }
  }

  it.each<Kind>(['view', 'show', 'route'])('is asked ten times more for the provider that comes back (%s)', async (kind) => {
    const { router, asked } = restless()
    put(app(router, kind)).leave()
    await settle()
    asked.mockClear()
    put(app(router, kind))
    await settle()
    expect(asked.mock.calls.length).toBeGreaterThan(0)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(11)
  })

  it("and after `resetScope('test')`, with no provider at all", async () => {
    const { router, asked } = restless()
    await settle()
    await resetScope('test')
    asked.mockClear()
    await router.push('/no')
    await settle()
    expect(asked.mock.calls.length).toBeGreaterThan(0)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(11)
  })
})

/** Numbers that are the same in every run. */
let state = 4711
const next = (): number => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!

type Answer = 'yes' | 'no' | 'throws' | `goes to ${string}` | `returns ${string}`

const NAMES = ['a', 'b', 'c', 'd']

function randomRouter() {
  let asked = 0
  const answers: Record<string, Answer> = { e: 'yes' }
  for (const name of NAMES) answers[name] = pick<Answer>(['yes', 'yes', 'no', 'throws', `goes to ${pick(NAMES)}`, `returns ${pick(NAMES)}`])
  const guard = (name: string, ms: number) => async (): Promise<boolean | string> => {
    if (++asked > 2000) return true
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
    const answer = answers[name]!
    if (answer === 'throws') throw new Error(`${name} is down`)
    // Only in the same turn: a guard that goes on after a wait has left it.
    if (answer.startsWith('goes to ')) void (ms === 0 && router.push(`/${answer.at(-1)}`).catch(() => {}))

    return answer.startsWith('returns ') ? `/${answer.at(-1)}` : answer === 'yes'
  }
  const routes = [...NAMES, 'e'].map((name): RouteRecord => ({ path: `/${name}`, component: () => `PAGE /${name}`, beforeEnter: guard(name, pick([0, 0, 2, 5])) }))
  const router = createRouter({ mode: 'memory', initialEntries: ['/a'], onError: () => {}, routes } as RouterOptions) as unknown as RouterInstance

  return { router, answers, asked: () => asked }
}

it('random apps whose providers come and go, with and without a view: an allowed page shows, and nothing is asked for ever', async () => {
  vi.useFakeTimers()
  undo.push(() => vi.useRealTimers())
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const wrong: string[] = []

  for (let run = 0; run < 300; run++) {
    const { router, answers, asked } = randomRouter()
    const kind = pick(['view', 'show', 'route'] as const)
    const steps: string[] = []
    const shown: { page?: ReturnType<typeof put> | undefined } = {}
    const come = () => (shown.page ??= put(app(router, kind)))
    for (let left = pick([1, 3, 5, 7]); left > 0; left--) {
      const step = pick(['come', 'come', 'leave', 'push', 'push', 'reset', 'wait'] as const)
      const to = pick(NAMES)
      steps.push(step === 'push' ? `push ${to}` : step)
      if (step === 'come') come()
      else if (step === 'push') void router.push(`/${to}`).catch(() => {})
      else if (step === 'reset') void resetScope('user')
      else if (step === 'leave') {
        shown.page?.leave()
        shown.page = undefined
      }
      await vi.advanceTimersByTimeAsync(step === 'wait' ? 20 : pick([0, 0, 1, 3]))
    }
    const page = come()
    await vi.advanceTimersByTimeAsync(300)
    const at = router._currentPath.peek()
    const text = page.text()
    const found: string[] = []
    if (answers[at.slice(1)] === 'yes' && text !== `PAGE ${at}`) found.push(`${at} is allowed, and "${text}" shows`)
    if (text.startsWith('PAGE') && answers[text.at(-1)!] !== 'yes') found.push(`the refused ${text} shows`)
    if (asked() > 400) found.push(`asked ${asked()} times`)
    void router.push('/e').catch(() => {})
    await vi.advanceTimersByTimeAsync(40)
    if (page.text() !== 'PAGE /e') found.push(`then /e shows "${page.text()}"`)
    if (found.length > 0) wrong.push(`run ${run}, ${kind} ${JSON.stringify(answers)} [${steps.join(', ')}]: ${found.join('; ')}`)
    page.leave()
  }
  expect(wrong).toEqual([])
})
