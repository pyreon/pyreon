/**
 * @vitest-environment happy-dom
 *
 * A deep link whose route code fails to load, through the REAL `startClient`
 * (#5085 follow-up). On an SPA cold start the router loads the first page when
 * zero mounts the app; on a page with server markup but no loader data it does
 * so before zero hydrates. Whichever way it is loaded, the FIRST navigation
 * failing before anything is shown must:
 *
 * - render the error state (never a blank page);
 * - report exactly once, after exactly one retry series;
 * - reload once for a stale chunk (a deploy), then report on the reloaded page;
 * - leave the success path alone (one loader run).
 */
import { h } from '@pyreon/core'
import type { RouteRecord, RouteSearch } from '@pyreon/router'
import { getActiveRouter, lazy, lazySearch, RouterView, serverData } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'

/** One full retry series: the first load plus 3 retries. */
const SERIES = 4

let stop: (() => void) | null = null

beforeEach(() => {
  sessionStorage.clear()
  delete (window as unknown as Record<string, unknown>).__PYREON_LOADER_DATA__
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  sessionStorage.clear()
  document.body.innerHTML = ''
})

/** A lazy validator whose chunk always fails with `error()`; counts loads. */
function failingValidator(error: () => Error) {
  const state = { loads: 0 }
  const validator = lazySearch(async () => {
    state.loads++
    await new Promise((r) => setTimeout(r, 1))
    throw error()
  })

  return { validator, state }
}

function adminRoutes(validator: RouteSearch, loader?: () => unknown): RouteRecord[] {
  return [
    { path: '/', component: () => h('p', null, 'home') },
    {
      path: '/admin',
      component: () => h('section', null, 'LAYOUT ', h(RouterView, null)),
      children: [
        {
          path: 'users',
          component: lazy(async () => () => h('p', null, 'SECRET-LEAF')),
          search: validator,
          ...(loader ? { loader } : {}),
        },
      ],
    },
  ]
}

function boot(routes: RouteRecord[], ssrMarkup: boolean, errors: unknown[]): HTMLElement {
  window.history.replaceState(null, '', '/admin/users?page=2')
  document.body.innerHTML = `<div id="app">${ssrMarkup ? '<section>SERVER MARKUP</section>' : ''}</div>`
  stop = startClient({ routes, onError: (err) => void errors.push(err) })

  return document.getElementById('app')!
}

const pastRetries = () => vi.advanceTimersByTimeAsync(8000)

describe('startClient: a deep link whose route code fails', () => {
  for (const ssrMarkup of [false, true]) {
    const label = ssrMarkup ? 'server markup without loader data' : 'SPA cold start'
    it(`${label}: renders the error state, reports once, after one retry series`, async () => {
      const { validator, state } = failingValidator(() => new Error('chunk failed'))
      const errors: unknown[] = []
      const app = boot(adminRoutes(validator), ssrMarkup, errors)
      await pastRetries()
      expect(state.loads).toBe(SERIES)
      expect(errors).toHaveLength(1)
      expect(String(errors[0])).toMatch(/chunk failed/)
      expect(app.textContent).not.toContain('SECRET-LEAF')
      expect(app.querySelector('[role="alert"]')?.textContent).toMatch(/could not be loaded/)
    })
  }

  it('SPA cold start, a stale chunk: reloads once; the reloaded page reports and shows the error state', async () => {
    const reloads: string[] = []
    vi.spyOn(window.location, 'reload').mockImplementation(() => void reloads.push('reload'))
    const stale = () => new TypeError('Failed to fetch dynamically imported module')

    const first = failingValidator(stale)
    const firstErrors: unknown[] = []
    boot(adminRoutes(first.validator), false, firstErrors)
    await pastRetries()
    expect(reloads).toEqual(['reload'])
    expect(firstErrors).toEqual([])
    stop?.()
    stop = null

    // The reloaded document, still failing within the window.
    const second = failingValidator(stale)
    const secondErrors: unknown[] = []
    const app = boot(adminRoutes(second.validator), false, secondErrors)
    await pastRetries()
    expect(reloads).toEqual(['reload'])
    expect(secondErrors).toHaveLength(1)
    expect(second.state.loads).toBe(SERIES)
    expect(app.querySelector('[role="alert"]')).not.toBeNull()
  })

  for (const ssrMarkup of [false, true]) {
    const label = ssrMarkup ? 'server markup without loader data' : 'SPA cold start'
    it(`${label}, success: the page renders and its loader runs once`, async () => {
      const validator = lazySearch(async () => (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') }))
      let runs = 0
      const errors: unknown[] = []
      const app = boot(
        adminRoutes(validator, () => {
          runs++
          return { ok: true }
        }),
        ssrMarkup,
        errors,
      )
      await vi.advanceTimersByTimeAsync(50)
      expect(errors).toEqual([])
      expect(runs).toBe(1)
      expect(app.textContent).toContain('SECRET-LEAF')
    })
  }
})

describe('the first page of an SPA, its loader slow or failing', () => {
  /** Every text the page showed. */
  let texts: string[]

  function land(loader: () => unknown): { app: HTMLElement; onError: ReturnType<typeof vi.fn> } {
    window.history.replaceState(null, '', '/x')
    document.body.innerHTML = '<div id="app"></div>'
    const app = document.querySelector<HTMLElement>('#app')!
    texts = []
    new MutationObserver(() => texts.push(app.textContent ?? '')).observe(app, { childList: true, subtree: true })
    const say = (text: string) => () => h('p', null, text)
    // Also an app whose `onError` cancels a failed navigation: there is no page to stay on.
    const onError = vi.fn(() => false as const)
    stop = startClient({
      onError,
      routes: [{ path: '/x', component: say('PAGE'), errorComponent: say('ERROR'), pendingComponent: say('LOADING'), loader: loader as never }],
    })

    return { app, onError }
  }
  const after = (ms: number, then: () => unknown) =>
    vi.fn(async () => {
      await new Promise((r) => setTimeout(r, ms))

      return then()
    })

  it('slow: the errorComponent never shows, and the loader runs once', async () => {
    const loader = after(500, () => undefined)
    const { app } = land(loader)
    await vi.advanceTimersByTimeAsync(1000)
    expect(app.textContent).toBe('PAGE')
    expect(texts).not.toContain('ERROR')
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('failing: the errorComponent, after one run and one report', async () => {
    const loader = after(500, () => {
      throw new Error('no')
    })
    const { app, onError } = land(loader)
    await vi.advanceTimersByTimeAsync(1000)
    expect(app.textContent).toBe('ERROR')
    expect(texts).not.toContain('PAGE')
    expect(loader).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('the first page of a client-only app', () => {
  const say = (text: string) => () => h('p', null, text)
  const answers = (ms: number, answer: () => unknown = () => true) =>
    vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))

      return answer()
    })

  /** Opens `/x#part` in a layout; `page` is the record of the page. */
  function open(page: Partial<RouteRecord>): { app: HTMLElement; guard: ReturnType<typeof answers> } {
    window.history.replaceState(null, '', '/x#part')
    document.body.innerHTML = '<div id="app"></div>'
    const guard = answers(5)
    stop = startClient({
      routes: [
        {
          path: '/',
          component: () => h('main', null, 'LAYOUT ', h(RouterView, null)),
          beforeEnter: guard as never,
          children: [
            { path: 'x', component: say('PAGE'), pendingComponent: say('LOADING'), ...page },
            { path: 'closed', component: say('CLOSED'), beforeEnter: () => false },
          ],
        },
      ],
    })

    return { app: document.getElementById('app')!, guard }
  }

  it('its layout and its pendingComponent show while its loader runs, and its guard is asked once', async () => {
    const loader = answers(500)
    const { app, guard } = open({ loader })
    const arrived = vi.fn()
    getActiveRouter()!.afterEach(arrived)
    await vi.advanceTimersByTimeAsync(3)
    expect(app.textContent).toBe('')
    await vi.advanceTimersByTimeAsync(50)
    expect(app.textContent).toBe('LAYOUT LOADING')
    await vi.advanceTimersByTimeAsync(1000)
    expect(app.textContent).toBe('LAYOUT PAGE')
    expect([guard.mock.calls.length, loader.mock.calls.length]).toEqual([1, 1])
    expect(arrived.mock.calls.map(([to, from]) => [to.path, from.matched.length])).toEqual([['/x', 0]])
  })

  describe('with middleware on the server', () => {
    const marked = { hasServerMiddleware: true, serverData: serverData() }

    it('the server is asked before anything of the page shows, once, and the address stays', async () => {
      const fetched = vi.fn(async (_url: string) => (await new Promise((resolve) => setTimeout(resolve, 20)), Response.json({ data: {} })))
      vi.stubGlobal('fetch', fetched)
      const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      const loader = answers(5)
      const { app, guard } = open({ ...marked, loader })
      const arrived = vi.fn()
      getActiveRouter()!.afterEach(arrived)
      await vi.advanceTimersByTimeAsync(20)
      expect([app.textContent, loader.mock.calls.length]).toEqual(['', 0])
      await vi.advanceTimersByTimeAsync(100)
      expect(app.textContent).toBe('LAYOUT PAGE')
      expect(fetched.mock.calls.map(([url]) => url)).toEqual([expect.stringMatching(/path=%2Fx.*gate=1/)])
      expect([guard.mock.calls.length, loader.mock.calls.length]).toEqual([1, 1])
      expect(window.location.pathname + window.location.hash).toBe('/x#part')
      expect(scrolled).not.toHaveBeenCalled()
      expect(arrived).toHaveBeenCalledTimes(1)
      vi.unstubAllGlobals()
    })

    it('in an app without a guard: the page shows when the server has answered, and `afterEach` runs once', async () => {
      for (const flag of ['__ZERO_ISLANDS_ONLY__', '__ZERO_SESSION__']) vi.stubGlobal(flag, false)
      const fetched = vi.fn(async () => (await new Promise((resolve) => setTimeout(resolve, 20)), Response.json({ data: {} })))
      vi.stubGlobal('fetch', fetched)
      window.history.replaceState(null, '', '/x')
      document.body.innerHTML = '<div id="app"></div>'
      stop = startClient({ routes: [{ path: '/x', component: say('PAGE'), ...marked }] })
      const app = document.getElementById('app')!
      const arrived = vi.fn()
      getActiveRouter()!.afterEach(arrived)
      await vi.advanceTimersByTimeAsync(10)
      expect([app.textContent, arrived.mock.calls.length]).toEqual(['', 0])
      await vi.advanceTimersByTimeAsync(100)
      expect([app.textContent, fetched.mock.calls.length]).toEqual(['PAGE', 1])
      expect(arrived.mock.calls.map(([to, from]) => [to.path, from.matched.length])).toEqual([['/x', 0]])
      vi.unstubAllGlobals()
    })

    it('a click that is refused meanwhile: the server is asked again, still before anything of the page shows', async () => {
      const fetched = vi.fn(async (_url: string) => (await new Promise((resolve) => setTimeout(resolve, 20)), Response.json({ data: {} })))
      vi.stubGlobal('fetch', fetched)
      const { app } = open(marked)
      const arrived = vi.fn()
      getActiveRouter()!.afterEach(arrived)
      await vi.advanceTimersByTimeAsync(10)
      const click = getActiveRouter()!.push('/closed')
      await vi.advanceTimersByTimeAsync(20)
      expect([await click, fetched.mock.calls.length, app.textContent]).toEqual(['cancelled', 2, ''])
      await vi.advanceTimersByTimeAsync(100)
      expect(app.textContent).toBe('LAYOUT PAGE')
      expect(window.location.pathname + window.location.hash).toBe('/x#part')
      expect(arrived.mock.calls.map(([to]) => to.path)).toEqual(['/x'])
      vi.unstubAllGlobals()
    })

    it('a server that refuses: the error state, and nothing of the page', async () => {
      const fetched = vi.fn(async () => Response.json({ error: 'navigation denied' }, { status: 403 }))
      vi.stubGlobal('fetch', fetched)
      const page = vi.fn(say('PAGE'))
      const { app } = open({ ...marked, component: page })
      await vi.advanceTimersByTimeAsync(200)
      expect(app.textContent).toContain('This page could not be loaded')
      expect([page.mock.calls.length, fetched.mock.calls.length]).toEqual([0, 1])
      vi.unstubAllGlobals()
    })
  })

  it('its guard has thrown: the first click on its own link asks again, and shows it', async () => {
    let isDown = true
    const { app } = open({
      beforeEnter: () => {
        if (isDown) throw new Error('the session service is down')
      },
    })
    await vi.advanceTimersByTimeAsync(50)
    expect(app.textContent).toContain('This page could not be loaded')
    isDown = false
    const click = getActiveRouter()!.push('/x')
    await vi.advanceTimersByTimeAsync(50)
    expect(await click).toBe('committed')
    expect(app.textContent).toBe('LAYOUT PAGE')
  })
})
