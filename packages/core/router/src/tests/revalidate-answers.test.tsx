/**
 * #5143 review: what a `revalidate()` does with each answer of the data
 * endpoint, and the failures nobody awaits.
 *
 * - An AUTHORISATION answer (403/404 from the guards, a guard or middleware
 *   failure, a middleware's `{ document: true }` envelope, an HTML page
 *   instead of data, a fetch redirected to a login page) means the data on
 *   screen is no longer vouched for: the page reloads (once per URL per
 *   minute), else the route shows its error state. A 401/403 envelope or an
 *   HTML login page used to leave the old data on screen.
 * - A SERVER failure (the loader failed: the endpoint says so in a
 *   machine-readable `failed` field; a 5xx that names no step, an HTML page
 *   from a proxy or a gateway's JSON error; the network) keeps the data: `onError` hears of it and `revalidate()`
 *   rejects. It used to reload the page.
 * - A refusal never reloads over a navigation in flight, and a successful
 *   revalidate clears the error state a refusal left.
 * - A guard that throws on the FIRST navigation is reported once and shows
 *   the error state (it used to be reported twice and leave a blank page).
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider, RouterView } from '../components'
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
  { path: '/other', component: () => h('p', null, 'other'), hasServerLoader: true, serverData: SD },
  { path: '/dash', component: Dash, hasServerLoader: true, serverData: SD, errorComponent: () => h('p', null, 'ERROR-STATE') },
]

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const html = (status: number, redirected = false): Response => {
  const res = new Response('<html>sign in</html>', { status, headers: { 'content-type': 'text/html' } })
  if (redirected) Object.defineProperty(res, 'redirected', { value: true })

  return res
}

let answer: (url: string) => Response | Promise<Response>
let reload: ReturnType<typeof vi.spyOn>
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
  vi.stubGlobal('fetch', async (url: string) => answer(String(url)))
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
  vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  vi.spyOn(window.location, 'replace').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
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

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

/** On /dash with its data shown; then the server's answer changes. */
async function onDash(onError?: RouterOptions['onError']): Promise<{ router: RouterInstance; root: HTMLElement }> {
  answer = () => json({ data: { '0': { secret: 'OLD-SECRET' } } })
  const router = createRouter({ routes, mode: 'history', ...(onError ? { onError } : {}) }) as RouterInstance
  const root = document.createElement('div')
  document.body.appendChild(root)
  mount(h(RouterProvider, { router }, h(RouterView, null)), root)
  expect(await router.push('/dash')).toBe('committed')
  expect(root.querySelector('#dash')?.textContent).toBe('OLD-SECRET')

  return { router, root }
}

describe('revalidate(): an authorisation answer drops the data on screen', () => {
  for (const [label, refuse] of [
    ['a middleware 401 envelope', () => json({ document: true }, 401)],
    ['a middleware 403 envelope', () => json({ document: true }, 403)],
    ['a guard returns false (403)', () => json({ error: 'navigation denied' }, 403)],
    ["a guard's notFound() (404)", () => json({ error: 'not found' }, 404)],
    ['a guard or middleware threw (500, failed: guard)', () => json({ error: 'guard or middleware failed', failed: 'guard' }, 500)],
    ['a 200 HTML page', () => html(200)],
    ['a 401 HTML page', () => html(401)],
    ['a fetch redirected to an HTML login page', () => html(200, true)],
  ] as const) {
    it(`${label}: the page reloads, then the error state replaces the data`, async () => {
      const onError = vi.fn()
      const { router, root } = await onDash(onError)
      try {
        answer = refuse
        await router.revalidate()
        expect(reload).toHaveBeenCalledTimes(1)
        // The reloaded app is refused again within the minute: the error state.
        await router.revalidate()
        await flush()
        expect(reload).toHaveBeenCalledTimes(1)
        expect(root.textContent).not.toContain('OLD-SECRET')
        expect(root.textContent).toContain('ERROR-STATE')
        expect(onError).toHaveBeenCalledTimes(1)
        expect(unhandled).toEqual([])
      } finally {
        router.destroy()
      }
    })
  }
})

describe('revalidate(): a server failure keeps the data, reports and rejects', () => {
  for (const [label, fail] of [
    ['the loader failed (500, failed: loader)', () => json({ error: 'loader failed', failed: 'loader' }, 500)],
    ['a 502 HTML page from a proxy', () => html(502)],
    ['a 503 HTML page from a proxy', () => html(503)],
    ['a 502 JSON error from a gateway (no failed field)', () => json({ message: 'Bad Gateway' }, 502)],
    ['a 500 JSON error that names no step', () => json({ error: 'internal' }, 500)],
    ['the network is down', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const) {
    it(label, async () => {
      const onError = vi.fn()
      const { router, root } = await onDash(onError)
      try {
        answer = fail
        await expect(router.revalidate()).rejects.toBeInstanceOf(Error)
        await flush()
        expect(reload).not.toHaveBeenCalled()
        expect(root.querySelector('#dash')?.textContent).toBe('OLD-SECRET')
        expect(onError).toHaveBeenCalledTimes(1)
        expect((onError.mock.calls[0]![1] as { path: string }).path).toBe('/dash')
      } finally {
        router.destroy()
      }
    })
  }
})

describe('revalidate(): a refusal and the navigations around it', () => {
  it('never reloads over a navigation in flight; that navigation still commits', async () => {
    const { router, root } = await onDash()
    try {
      answer = (url) =>
        url.includes(encodeURIComponent('/other'))
          ? new Promise((r) => setTimeout(() => r(json({ data: {} })), 30))
          : json({ error: 'navigation denied' }, 403)
      const toOther = router.push('/other')
      await flush()
      // The data request of /other is still in flight.
      expect(router.currentRoute().path).toBe('/dash')
      await router.revalidate()
      expect(reload).not.toHaveBeenCalled()
      // The data on screen is not shown meanwhile.
      expect(root.textContent).not.toContain('OLD-SECRET')
      expect(await toOther).toBe('committed')
      await flush()
      expect(root.textContent).toContain('other')
    } finally {
      router.destroy()
    }
  })

  it('a successful revalidate clears the error state a refusal left', async () => {
    const { router, root } = await onDash()
    try {
      answer = () => json({ error: 'navigation denied' }, 403)
      await router.revalidate()
      await router.revalidate()
      await flush()
      expect(root.textContent).toContain('ERROR-STATE')
      // Signed in again.
      answer = () => json({ data: { '0': { secret: 'NEW-SECRET' } } })
      await router.revalidate()
      await flush()
      expect(router._initialError()).toBeNull()
      expect(root.querySelector('#dash')?.textContent).toBe('NEW-SECRET')
    } finally {
      router.destroy()
    }
  })
})

describe('a guard that throws on the first navigation', () => {
  const guarded: RouteRecord[] = [
    { path: '/', component: Home },
    {
      path: '/g',
      component: () => h('p', null, 'G'),
      errorComponent: () => h('p', null, 'ERROR-STATE'),
      beforeEnter: () => {
        throw new Error('auth service down')
      },
    },
  ]

  function start(onError: RouterOptions['onError']): { router: RouterInstance; root: HTMLElement } {
    window.history.replaceState(null, '', '/g')
    const router = createRouter({ routes: guarded, mode: 'history', ...(onError ? { onError } : {}) }) as RouterInstance
    const root = document.createElement('div')
    document.body.appendChild(root)
    mount(h(RouterProvider, { router }, h(RouterView, null)), root)

    return { router, root }
  }

  it('the initial pipeline: reported once, the error state shown', async () => {
    const onError = vi.fn()
    const { router, root } = start(onError)
    try {
      await router.isReady()
      await flush()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(root.textContent).toContain('ERROR-STATE')
      expect(root.textContent).not.toContain('G')
    } finally {
      router.destroy()
    }
  })

  it('then a click on its own link: the guard is asked again, and the error state stays while it throws', async () => {
    const onError = vi.fn()
    const { router, root } = start(onError)
    try {
      await flush()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(await router.push('/g')).toBe('cancelled')
      await flush()
      expect(onError).toHaveBeenCalledTimes(2)
      expect(root.textContent).toContain('ERROR-STATE')
    } finally {
      router.destroy()
    }
  })
})
