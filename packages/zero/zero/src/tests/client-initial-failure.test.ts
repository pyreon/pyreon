/**
 * @vitest-environment happy-dom
 *
 * A deep link whose route code fails to load, through the REAL `startClient`
 * (#5085 follow-up). zero mounts and then replays the URL on screen
 * (`router.replace(currentPath)`) to run loaders on an SPA cold start; on a
 * page with server markup but no loader data it first runs the initial
 * navigation through `preloadComponents`. Whichever pipeline runs it, the
 * FIRST navigation failing before anything committed must:
 *
 * - render the error state (never a blank page);
 * - report exactly once, after exactly one retry series;
 * - reload once for a stale chunk (a deploy), then report on the reloaded page;
 * - leave the success path alone (one loader run).
 *
 * Tests that mount RouterView directly miss the replay: it supersedes the
 * router's own initial pipeline, so the failure arrives through `navigate`.
 */
import { h } from '@pyreon/core'
import type { RouteRecord, RouteSearch } from '@pyreon/router'
import { lazy, lazySearch, RouterView } from '@pyreon/router'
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
