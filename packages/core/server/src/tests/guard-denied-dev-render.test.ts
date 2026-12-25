import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, RouterView } from '@pyreon/router'
import { renderPage } from '../render-page'

// Review of #5140: `currentRoute()` hides a refused initial chain (`matched:
// []`) while the gate is shut. `renderPage({ bailOnUnmatched })` (zero's dev
// SSR) read it and answered `unmatched`, so a guard-denied page became the dev
// 404 while production rendered the (gated, empty) page. "Unmatched" is about
// the URL, not the guard: it reads the route at the path.
const App: ComponentFn = () => h(RouterView, null)
const Page: ComponentFn = () => h('p', null, 'page')

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
const routes = (): RouteRecord[] => [
  { path: '/', component: Page },
  { path: '/x', component: () => h('p', null, 'SECRET-X'), meta: { title: 'SECRET-TITLE' }, beforeEnter: () => false },
]

describe('#5140 review: a guard-denied page is not "unmatched" in dev SSR', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  it('bailOnUnmatched answers what production answers: the gated page, no secret', async () => {
    const make = () => createRouter({ routes: routes(), mode: 'history', url: '/x' })
    const dev = await renderPage(App, make, '/x', { bailOnUnmatched: true })
    const prod = await renderPage(App, make, '/x', {})
    expect(dev).toMatchObject({ kind: 'html', status: 403 })
    expect(prod).toMatchObject({ kind: 'html', status: 403 })
    expect(JSON.stringify(dev)).not.toContain('SECRET')
  })

  it('a URL no route matches is still unmatched', async () => {
    const dev = await renderPage(App, () => createRouter({ routes: routes(), mode: 'history', url: '/nope' }), '/nope', {
      bailOnUnmatched: true,
    })
    expect(dev.kind).toBe('unmatched')
  })
})
