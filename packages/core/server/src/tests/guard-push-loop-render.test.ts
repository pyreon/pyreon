import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { NavigationGuard, RouteRecord, Router } from '@pyreon/router'
import { createRouter, getRedirectInfo, RouterView } from '@pyreon/router'
import { renderPage } from '../render-page'

// #5112 through a host's render: a custom SSR host that creates its own router
// (guards that close over it can `push()`) and renders with `renderPage`.
// Guards that push each other used to loop forever in microtasks: the request
// never answered and every timer of the process starved. Now the pushed
// navigations inherit the redirect depth and run inside the request: past the
// cap `renderPage` rejects (the host's error path: 500, no-store), and nothing
// keeps running after it.
const App: ComponentFn = () => h(RouterView, null)
const Page: ComponentFn = () => h('p', null, 'page')
const LIMIT = 60

function loopingRouter(): { router: Router; calls: () => number } {
  const holder: { router: Router | null; calls: number } = { router: null, calls: 0 }
  const pushTo =
    (target: string): NavigationGuard =>
    () => {
      if (++holder.calls > LIMIT) return true
      void holder.router!.push(target)
      return false
    }
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the looping routes matter
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/a', component: Page, beforeEnter: pushTo('/b') },
    { path: '/b', component: Page, beforeEnter: pushTo('/a') },
  ]
  const router = createRouter({ routes, url: '/a', mode: 'history' })
  holder.router = router

  return { router, calls: () => holder.calls }
}

describe('#5112: guards that push each other, through renderPage', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  test('the render rejects at the redirect cap; timers run; nothing runs after it', async () => {
    const { router, calls } = loopingRouter()
    let timerFired = false
    setTimeout(() => {
      timerFired = true
    }, 0)
    const err = await renderPage(App, router, '/a').then(
      () => null,
      (e: unknown) => e,
    )
    expect(getRedirectInfo(err)).toBeNull()
    expect(String((err as Error)?.message)).toMatch(/more than 10 redirects/)
    expect(calls()).toBe(11)
    await new Promise<void>((r) => setTimeout(r, 0))
    expect(calls()).toBe(11)
    expect(timerFired).toBe(true)
  })
})
