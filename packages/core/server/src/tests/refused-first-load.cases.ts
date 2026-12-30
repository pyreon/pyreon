/**
 * A page the server rendered that the browser's own guard refuses with
 * `notFound()`, shared by `@pyreon/server`'s client entry
 * (`refused-first-load.test.ts`) and `@pyreon/zero`'s
 * (`zero/src/tests/refused-first-load.test.ts`).
 *
 * The refusal takes effect at once: the server's markup leaves the screen when
 * the guard has answered, not when the code that selects the not-found page
 * has loaded. The page appears when that code is there; when it never arrives,
 * the error state of a refused page does (#5495), and the failure is reported once.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { notFound, type RouteRecord, RouterView } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** How the code of the page selection loads (the test file puts it into `lazyGuardNotFoundPages`). */
export interface PageCode {
  arrives: () => Promise<void>
}

const tick = (): Promise<unknown> => vi.advanceTimersByTimeAsync(1)

export function refusedFirstLoadSuite(entry: string, start: (routes: RouteRecord[]) => () => void, code: PageCode): void {
  const win = window as unknown as Record<string, unknown>
  let stop: (() => void) | undefined
  let ran: string[]
  let errors: ReturnType<typeof vi.spyOn>

  const routes = (): RouteRecord[] => [
    {
      path: '/',
      component: () => h('main', null, h(RouterView, null)),
      notFoundComponent: () => h('p', null, 'the not-found page'),
      children: [
        {
          path: 'private',
          beforeEnter: () => {
            ran.push('guard')
            notFound()
          },
          component: () => {
            ran.push('page')

            return h('p', null, 'the refused page')
          },
        },
      ],
    },
  ]

  /** Lands on the page as the server sent it; `withData`: it came with loader data, so nothing is loaded again. */
  function land(withData: boolean): HTMLElement {
    window.history.replaceState(null, '', '/private')
    if (withData) win.__PYREON_LOADER_DATA__ = { '/': null }
    document.body.innerHTML = '<div id="app"><main><p>the refused page</p></main></div>'
    stop = start(routes())

    return document.getElementById('app')!
  }

  describe(`${entry}: a first load the browser's guard refuses`, () => {
    beforeEach(() => {
      ran = []
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      errors = vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
      stop?.()
      stop = undefined
      vi.useRealTimers()
      vi.restoreAllMocks()
      delete win.__PYREON_LOADER_DATA__
      document.body.innerHTML = ''
      window.history.replaceState(null, '', '/')
    })

    it.each([true, false])('the page goes at once and the not-found page follows its code (loader data: %s)', async (withData) => {
      let arrive!: () => void
      const arrived = new Promise<void>((r) => {
        arrive = r
      })
      code.arrives = () => arrived
      const app = land(withData)
      expect(app.textContent).toBe('the refused page')
      await tick()
      expect(ran).toContain('guard')
      expect(app.textContent).toBe('')
      await vi.advanceTimersByTimeAsync(5000)
      expect(app.textContent).toBe('')
      arrive()
      // The import itself is real: it takes the time it takes.
      await vi.waitFor(() => expect(app.textContent).toBe('the not-found page'))
      expect(ran).not.toContain('page')
    })

    it.each([
      ['offline', true],
      ['offline', false],
      ['Failed to fetch dynamically imported module', true],
      ['Failed to fetch dynamically imported module', false],
    ])('code that never arrives (%s, loader data: %s): the page stays away, its error state shows, reported once, no reload', async (message, withData) => {
      const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
      const failure = new TypeError(message)
      let loads = 0
      code.arrives = async () => {
        loads++
        throw failure
      }
      const app = land(withData)
      await tick()
      expect(app.textContent).toBe('')
      await vi.advanceTimersByTimeAsync(8000)
      expect(app.textContent).toBe('This page could not be loaded. Reload the page to try again.')
      // One series: the first load and the three retries of a route's code.
      expect(loads).toBe(4)
      // The router's own line in development; an entry's `onError` may write another.
      const lines = errors.mock.calls.filter(([text, , error]: unknown[]) => String(text).startsWith('[Pyreon Router]') && error === failure)
      expect(lines).toHaveLength(1)
      expect(reload).not.toHaveBeenCalled()
      expect(ran).not.toContain('page')
    })

    it('a page that must not stay goes at the start, also when its guard says false', async () => {
      window.history.replaceState(null, '', '/private')
      document.body.innerHTML = '<div id="app"><main><div data-pyreon-router-view><p>the page before</p></div></main></div>'
      await resetScope('user', { tabs: false })
      const page = { path: '/private', beforeEnter: () => false, component: () => h('p', null, 'the refused page') }
      stop = start([page])
      const app = document.getElementById('app')!
      expect(app.textContent).toBe('')
      await tick()
      expect(app.textContent).toBe('This page could not be loaded. Reload the page to try again.')
      await resetScope('test')
    })
  })
}
