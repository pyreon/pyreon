/**
 * #5130, the client half.
 *
 * 1. A `Link` whose navigation fails (its data request answers 5xx or
 *    the network is down): `push()` rejects. The click handler used to drop
 *    that promise, so the visitor saw nothing happen, `onError` never heard
 *    of it and the browser logged an unhandled rejection. Now the failure
 *    reaches `onError` (the dev console without one), never an unhandled
 *    rejection.
 * 2. A `revalidate()` the server refuses (a guard denial, 403/404, or a
 *    500 that is not a loader failure: after a logout, say) used to be cancelled and leave
 *    the earlier, now unauthorised data on screen. It now loads the page as a
 *    document (a reload of the URL on screen), so the server answers it as on
 *    a full page load. A second refusal for the same URL within a minute
 *    (the reload came back to an app that revalidates straight away) does not
 *    reload again: the route is replaced by its error state. The other
 *    refusals, and the answers that keep the data (a loader failure, a
 *    proxy's 5xx page, the network), are in `revalidate-answers.test.tsx`.
 *
 * The same flow against zero's real data endpoint (logout, then revalidate,
 * with a server guard that returns false, redirects and throws) is in zero's
 * `data-path-server-view.test.ts` (node).
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider, RouterView } from '../components'
import { Link } from '../link'
import { useLoaderData } from '../loader'
import { createRouter, setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const SD = serverData()
const Home = () => h('p', null, 'home')

const Dash = () => {
  const data = useLoaderData<{ secret: string }>()
  return h('h1', { id: 'dash' }, () => data()?.secret ?? '')
}

const routes: RouteRecord[] = [
  { path: '/', component: Home },
  { path: '/login', component: Home },
  { path: '/dash', component: Dash, hasServerLoader: true, serverData: SD },
]

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let answer: () => Response | Promise<Response>
let reload: ReturnType<typeof vi.spyOn>
let consoleError: ReturnType<typeof vi.spyOn>
const unhandled: unknown[] = []
const onUnhandled = (reason: unknown): void => void unhandled.push(reason)

/** Node's process (the test runs in node under happy-dom): where an unhandled rejection surfaces. */
const proc = (globalThis as unknown as {
  process: { on(event: string, fn: (r: unknown) => void): void; off(event: string, fn: (r: unknown) => void): void }
}).process

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  unhandled.length = 0
  proc.on('unhandledRejection', onUnhandled)
  vi.stubGlobal('fetch', async () => answer())
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  vi.spyOn(window.location, 'replace').mockImplementation(() => {})
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  proc.off('unhandledRejection', onUnhandled)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setActiveRouter(null)
  sessionStorage.clear()
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

function app(onError?: RouterOptions['onError']): { router: RouterInstance; root: HTMLElement } {
  const router = createRouter({ routes, mode: 'history', ...(onError ? { onError } : {}) }) as RouterInstance
  const root = document.createElement('div')
  document.body.appendChild(root)
  mount(h(RouterProvider, { router }, h(Link, { to: '/dash' }, 'Dash'), h(RouterView, null)), root)

  return { router, root }
}

const click = (el: Element): void => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))

/** Let the click's navigation and any rejection handlers run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('a Link whose navigation fails (#5130)', () => {
  for (const [label, fail] of [
    ['the data request answers 500', () => json({ error: 'loader failed' }, 500)],
    ['the network is down', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const) {
    it(`${label}: reported through onError, never an unhandled rejection`, async () => {
      answer = fail
      const onError = vi.fn()
      const { router, root } = app(onError)
      try {
        click(root.querySelector('a')!)
        await flush()
        expect(onError).toHaveBeenCalledTimes(1)
        expect(onError.mock.calls[0]![0]).toBeInstanceOf(Error)
        expect((onError.mock.calls[0]![1] as { path: string }).path).toBe('/dash')
        expect(router.currentRoute().path).toBe('/')
        expect(unhandled).toEqual([])
      } finally {
        router.destroy()
      }
    })
  }

  it('without onError: the console names the path and the error, never an unhandled rejection', async () => {
    answer = () => json({ error: 'loader failed' }, 500)
    const { router, root } = app()
    try {
      click(root.querySelector('a')!)
      await flush()
      const call = consoleError.mock.calls.find((c: unknown[]) => c.some((a) => a instanceof Error))
      expect(call).toBeDefined()
      expect(call).toContain('/dash')
      expect(unhandled).toEqual([])
    } finally {
      router.destroy()
    }
  })
})

describe('a revalidate() the server refuses (#5130)', () => {
  /** On /dash with its data shown, then the server's answer changes (a logout). */
  async function onDash(onError?: RouterOptions['onError']) {
    answer = () => json({ data: { '0': { secret: 'OLD-SECRET' } } })
    const r = app(onError)
    expect(await r.router.push('/dash')).toBe('committed')
    expect(r.root.querySelector('#dash')?.textContent).toBe('OLD-SECRET')

    return r
  }

  for (const [label, status, body] of [
    ['a guard returns false (403)', 403, { error: 'x' }],
    ["a guard's notFound() (404)", 404, { error: 'x' }],
    // zero's endpoint names the failed step; a 5xx that names none is a
    // server failure and keeps the data (`revalidate-answers.test.tsx`).
    ['a guard throws (500)', 500, { error: 'guard or middleware failed', failed: 'guard' }],
  ] as const) {
    it(`${label}: the page loads as a document (a reload of the URL on screen)`, async () => {
      const { router } = await onDash()
      try {
        answer = () => json(body, status)
        await router.revalidate()
        expect(reload).toHaveBeenCalledTimes(1)
      } finally {
        router.destroy()
      }
    })
  }

  it('a guard redirects: the client follows it (replace), the old route is gone', async () => {
    const { router, root } = await onDash()
    try {
      answer = () => json({ redirect: { to: '/login', status: 307 } })
      await router.revalidate()
      await vi.waitFor(() => expect(router.currentRoute().path).toBe('/login'))
      expect(root.textContent).not.toContain('OLD-SECRET')
      expect(reload).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })

  it('refused again right after the reload: no second reload, the error state replaces the old data', async () => {
    const onError = vi.fn()
    const { router, root } = await onDash(onError)
    try {
      answer = () => json({ error: 'navigation denied' }, 403)
      await router.revalidate()
      expect(reload).toHaveBeenCalledTimes(1)
      // The reloaded app revalidates straight away and is refused again.
      await router.revalidate()
      expect(reload).toHaveBeenCalledTimes(1)
      expect(root.textContent).not.toContain('OLD-SECRET')
      expect(router._initialError()).not.toBeNull()
      expect(onError).toHaveBeenCalledTimes(1)
      // The next approved navigation clears it.
      answer = () => json({ data: {} })
      expect(await router.push('/')).toBe('committed')
      expect(router._initialError()).toBeNull()
      expect(root.textContent).toContain('home')
    } finally {
      router.destroy()
    }
  })

  it('a network failure (no answer from the server) rejects as before: nothing says the data is refused', async () => {
    const { router, root } = await onDash()
    try {
      answer = () => Promise.reject(new TypeError('Failed to fetch'))
      await expect(router.revalidate()).rejects.toThrow('Failed to fetch')
      expect(reload).not.toHaveBeenCalled()
      expect(root.querySelector('#dash')?.textContent).toBe('OLD-SECRET')
    } finally {
      router.destroy()
    }
  })

  it('a refused PUSH is still a cancelled navigation, never a document load', async () => {
    answer = () => json({ error: 'navigation denied' }, 403)
    const { router } = app()
    try {
      expect(await router.push('/dash')).toBe('cancelled')
      expect(reload).not.toHaveBeenCalled()
    } finally {
      router.destroy()
    }
  })
})
