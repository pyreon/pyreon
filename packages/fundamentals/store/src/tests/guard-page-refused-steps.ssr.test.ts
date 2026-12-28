// @vitest-environment node
/**
 * #5114 round 6: what a step that ran before the refusal loaded never
 * reaches the refused user (the steps of the page's own layouts aside). All middleware runs before any `beforeEnter`, so
 * a child's middleware has loaded its document into a store by the time its
 * parent's guard refuses. The not-found page shares the request's stores: a
 * layout can render them and the transfer sends them. So such a denial is the
 * bare 404, with no layouts and no transfer. Checked on the whole response
 * body: string and stream documents, and `renderPage` (the one place a global
 * guard reaches a server render).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createRouter, type NavigationGuard, notFound, type RouteRecord, RouterView } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { createHandler, renderPage } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineStore, resetAllStores } from '../index'

const SECRET = 'TOP-SECRET-DOC'
const useDoc = defineStore('refused-doc', () => ({ body: signal('none'), user: signal('anon') }))

const App: ComponentFn = () => h(RouterView, null)
const Page: ComponentFn = () => h('p', null, 'PAGE')

/** Renders the store: without the rule the HTML itself carries the document. */
const Layout: ComponentFn = () =>
  h('section', { id: 'layout' }, () => `doc=${useDoc().store.body()} user=${useDoc().store.user()}`, h(RouterView, null))

const NotFound: ComponentFn = () => h('p', { id: 'nf' }, () => `nf doc=${useDoc().store.body()}`)
const Group: ComponentFn = () => h(RouterView, null)

const loadDoc = (): void => useDoc().store.body.set(SECRET)
const deny = (): never => notFound()
/** An ownership check that can only decide once the document is loaded. */
const checkDoc = (): true => (useDoc().store.body() === SECRET ? notFound() : true)
const checkMw = (): void => void checkDoc()

/** The root layout (it signs the user in) around `child`. */
const inLayout = (child: RouteRecord): RouteRecord[] => [
  {
    path: '/',
    component: Layout,
    notFoundComponent: NotFound,
    middleware: () => useDoc().store.user.set('alice'),
    children: [child],
  },
]

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  resetAllStores()
})

const explained = () => warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('bare 404'))

const documents: Record<string, { routes: () => RouteRecord[]; url: string }> = {
  "a parent's guard refuses, its child's middleware loaded the document": {
    routes: () =>
      inLayout({ path: 'admin', component: Group, beforeEnter: deny, children: [{ path: 'users', component: Page, middleware: loadDoc }] }),
    url: '/admin/users',
  },
  "one route's middleware loads the document, its own guard refuses": {
    routes: () => inLayout({ path: 'doc', component: Page, middleware: loadDoc, beforeEnter: deny }),
    url: '/doc',
  },
  "one route's first guard loads the document, its second refuses": {
    routes: () => inLayout({ path: 'doc', component: Page, beforeEnter: [() => (loadDoc(), true), deny] }),
    url: '/doc',
  },
  // The denier is also the function that ran first: only its place in the array tells them apart.
  'beforeEnter [check, load, check]: the second check refuses because of what load fetched': {
    routes: () => inLayout({ path: 'doc', component: Page, beforeEnter: [checkDoc, () => (loadDoc(), true), checkDoc] }),
    url: '/doc',
  },
  'middleware [check, load, check]: the second check refuses because of what load fetched': {
    routes: () => inLayout({ path: 'doc', component: Page, middleware: [checkMw, loadDoc, checkMw] }),
    url: '/doc',
  },
}

describe('a refused route whose step ran: the bare 404, with nothing of what it loaded', () => {
  for (const mode of ['string', 'stream'] as const) {
    for (const [name, { routes, url }] of Object.entries(documents)) {
      it(`${mode}: ${name}`, async () => {
        const handler = createHandler({ App, routes: routes(), mode })
        const res = await handler(new Request(`http://localhost${url}`))
        const body = await res.text()
        expect(res.status).toBe(404)
        expect(body).not.toContain(SECRET)
        expect(body).toBe('Not Found')
        expect(res.headers.get('Cache-Control')).toBe('private, no-store')
        expect(explained()).toHaveLength(1)
        // Once per route, not once per request.
        await (await handler(new Request(`http://localhost${url}`))).text()
        expect(explained()).toHaveLength(1)
      })
    }

    it(`${mode}: a refused route whose steps did not run keeps the page, its layout and its transfer`, async () => {
      const routes = inLayout({ path: 'doc', component: Page, beforeEnter: deny })
      const res = await createHandler({ App, routes, mode })(new Request('http://localhost/doc'))
      const body = await res.text()
      expect(res.status).toBe(404)
      expect(body).toContain('id="layout"')
      expect(body).toContain('id="nf"')
      expect(body).toContain('user=alice')
      expect(body).toContain('__PYREON_TRANSFER__')
      expect(explained()).toHaveLength(0)
    })
  }

  // No layout lies above a global guard, so its page stands alone; it renders
  // the store itself.
  const denyDoc: NavigationGuard = (to) => (to.path === '/doc' && to.isNotFound !== true ? notFound() : true)
  const render = (doc: Partial<RouteRecord>, beforeEach: NavigationGuard[] = [denyDoc]) =>
    renderPage(
      App,
      () =>
        createRouter({
          routes: [
            { path: '/doc', component: Page, ...doc },
            { path: '/', component: Page, notFoundComponent: NotFound },
          ],
          url: '/doc',
          mode: 'history',
          beforeEach,
          guardNotFound: guardNotFoundPages(),
        }),
      '/doc',
    )

  it('renderPage: a global guard refuses a route whose middleware loaded the document', async () => {
    const result = await render({ middleware: loadDoc })
    expect(JSON.stringify(result)).not.toContain(SECRET)
    expect(result.kind).toBe('guardNotFound')
  })

  it('renderPage: a global guard refuses a route whose beforeEnter loaded the document', async () => {
    const result = await render({ beforeEnter: () => (loadDoc(), true) })
    expect(JSON.stringify(result)).not.toContain(SECRET)
    expect(result.kind).toBe('guardNotFound')
  })

  it('renderPage: a global guard refuses after another global guard loaded the document', async () => {
    const result = await render({}, [(to) => (to.path === '/doc' && loadDoc(), true), denyDoc])
    expect(JSON.stringify(result)).not.toContain(SECRET)
    expect(result.kind).toBe('guardNotFound')
    expect(String(explained()[0]?.[0])).toContain('after another global guard had run')
  })

  it('an approved layout with steps of its own, between the page and the refusing route: bare; with its own notFoundComponent, its page', async () => {
    const answer = async (group: Partial<RouteRecord>) => {
      const child: RouteRecord = {
        path: 'app',
        component: Group,
        beforeEnter: () => true,
        ...group,
        children: [{ path: 'doc', component: Page, beforeEnter: deny }],
      }
      const res = await createHandler({ App, routes: inLayout(child) })(new Request('http://localhost/app/doc'))

      return res.text()
    }
    expect(await answer({})).toBe('Not Found')
    expect(await answer({ notFoundComponent: NotFound })).toContain('id="nf"')
  })

  it('renderPage: a global guard refuses a route without steps: the page', async () => {
    const result = await render({})
    if (result.kind !== 'html') throw new Error(`expected a page, got ${result.kind}`)
    expect(result.status).toBe(404)
    expect(result.appHtml).toContain('id="nf"')
  })
})
