/**
 * @vitest-environment happy-dom
 *
 * #5143 review: every navigation zero starts and nobody awaits reports a
 * failure through the router's one reporter (`onError`, else the console),
 * once, and never leaves an unhandled rejection: a `<Link>` click, a locale
 * switch (`switchLocale`), and `<Form>`'s redirect and revalidate. Each used to
 * drop the rejected promise (`router.push(...)`, `void router.push(...)`) or
 * let it reject the submit.
 */
import { h } from '@pyreon/core'
import type { RouteRecord, RouterOptions } from '@pyreon/router'
import { createRouter, RouterProvider, serverData, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSubmission } from '../actions'
import { switchLocale } from '../i18n-routing'
import { _actionStub, _registerI18nConfig, _resetActions } from '../internal'
import { Link } from '../link'

const SD = serverData()
const Page = () => h('p', null, 'page')

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
const routes: RouteRecord[] = [
  { path: '/', component: Page },
  { path: '/dash', component: Page, hasServerLoader: true, serverData: SD },
  { path: '/de/dash', component: Page, hasServerLoader: true, serverData: SD },
]

const unhandled: unknown[] = []
const onUnhandled = (reason: unknown): void => void unhandled.push(reason)

/** Node's process (the test runs in node under happy-dom): where an unhandled rejection surfaces. */
const proc = (globalThis as unknown as {
  process: { on(event: string, fn: (r: unknown) => void): void; off(event: string, fn: (r: unknown) => void): void }
}).process

/** The data endpoint fails (the loader threw); an action answers with data or a redirect. */
function serve(action: unknown): void {
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).includes('/_pyreon/data')) {
      return new Response('{"error":"loader failed","failed":"loader"}', {
        status: 500,
        headers: { 'content-type': 'application/json' },
      })
    }

    return Response.json(action)
  })
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

let host: HTMLElement

beforeEach(() => {
  unhandled.length = 0
  proc.on('unhandledRejection', onUnhandled)
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  proc.off('unhandledRejection', onUnhandled)
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  _resetActions()
  setActiveRouter(null)
})

function start(url: string, onError: NonNullable<RouterOptions['onError']>) {
  const router = createRouter({ routes, mode: 'memory', url, onError })
  setActiveRouter(router)

  return router
}

describe('a navigation zero starts and nobody awaits reports its failure once', () => {
  it('a <Link> click', async () => {
    serve(null)
    const onError = vi.fn()
    const router = start('/', onError)
    mount(h(RouterProvider, { router }, h(Link, { href: '/dash' }, 'go')), host)
    host.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    expect((onError.mock.calls[0]![1] as { path: string }).path).toBe('/dash')
    expect(unhandled).toEqual([])
    router.destroy()
  })

  it('a locale switch', async () => {
    serve(null)
    const onError = vi.fn()
    const router = start('/dash', onError)
    await router.isReady().catch(() => {})
    onError.mockClear()
    _registerI18nConfig({ locales: ['en', 'de'], defaultLocale: 'en' })
    try {
      await expect(switchLocale('de')).resolves.toBeUndefined()
    } finally {
      _registerI18nConfig(undefined)
    }
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    expect((onError.mock.calls[0]![1] as { path: string }).path).toBe('/de/dash')
    expect(unhandled).toEqual([])
    router.destroy()
  })

  it("<Form>'s redirect", async () => {
    serve({ kind: 'redirect', to: '/dash' })
    const onError = vi.fn()
    const router = start('/', onError)
    const sub = useSubmission(_actionStub('action_redirect'))
    await expect(sub.submit({}, { url: 'http://localhost/' })).resolves.toBeUndefined()
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(unhandled).toEqual([])
    router.destroy()
  })

  it("<Form>'s revalidate: reported once (the revalidate and the Form share one reporter)", async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: {} }))
    const onError = vi.fn()
    const router = start('/', onError)
    expect(await router.push('/dash')).toBe('committed')
    serve({ kind: 'data', status: 200, data: { ok: true } })
    const sub = useSubmission(_actionStub('action_save'))
    await expect(sub.submit({}, { url: 'http://localhost/dash' })).resolves.toBeUndefined()
    await flush()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(unhandled).toEqual([])
    router.destroy()
  })
})
