/**
 * #5185: a page an `<ErrorBoundary>` rendered its fallback in answers 200, but
 * it is not the page. Before boundaries worked on the server the throw made it
 * a 500, which kept it out of the ISR store; the request's mark now does the
 * same. A real `createServer` app in ISR mode with a real boundary.
 */
import type { ComponentFn } from '@pyreon/core'
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { NotFoundBoundary, notFound, RouterView } from '@pyreon/router'
import { createHandler } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'
import type { ZeroConfig } from '../types'

let broken = false

const Widget: ComponentFn = () => {
  if (broken) throw new Error('widget failed')
  return h('p', { id: 'widget' }, 'widget ok')
}

const Page: ComponentFn = () =>
  h('main', null, h('h1', null, 'page'), h(ErrorBoundary, { fallback: () => h('p', { id: 'fb' }, 'fallback') }, h(Widget, null)))

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
const routes: RouteRecord[] = [{ path: '/', component: Page }]

// #5210: a component's notFound() a NotFoundBoundary caught; #5185: a page
// whose route error page stands in for it.
const Gone: ComponentFn = () => h(NotFoundBoundary, { fallback: h('p', { id: 'nf' }, 'gone') }, h(() => notFound(), null))

const Throws: ComponentFn = () => {
  throw new Error('page failed')
}

const RouteErrorPage: ComponentFn = () => h('p', { id: 'route-error' }, 'route error page')

const statusRoutes: RouteRecord[] = [
  { path: '/gone', component: Gone },
  { path: '/throws', component: Throws, errorComponent: RouteErrorPage },
]

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms))
const get = () => new Request('http://localhost/', { headers: { accept: 'text/html' } })

function app(revalidate: number, ssrMode: 'string' | 'stream' = 'string') {
  const config: ZeroConfig = { mode: 'isr', isr: { revalidate }, ssr: { mode: ssrMode } }
  return createServer({ routes, config })
}

afterEach(() => {
  broken = false
  vi.restoreAllMocks()
})

describe('ISR never stores a page that showed an ErrorBoundary fallback (#5185)', () => {
  for (const ssrMode of ['string', 'stream'] as const) {
    it(`${ssrMode}: the first render is answered (200, BYPASS) and not stored; a later good render is`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const handler = app(60, ssrMode)
      broken = true
      const first = await handler(get())
      expect(first.status).toBe(200)
      expect(await first.text()).toContain('fallback')
      expect(first.headers.get('x-isr-cache')).toBe('BYPASS')
      // Nor may any other cache keep it.
      expect(first.headers.get('cache-control')).toBe('no-store')

      broken = false
      const second = await handler(get())
      expect(second.headers.get('x-isr-cache')).toBe('MISS')
      expect(await second.text()).toContain('widget ok')
      const third = await handler(get())
      expect(third.headers.get('x-isr-cache')).toBe('HIT')
      expect(await third.text()).toContain('widget ok')
    })
  }

  it('a revalidation that shows a fallback keeps the good stored page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const handler = app(0.001)
    expect(await (await handler(get())).text()).toContain('widget ok') // MISS, stored
    await tick(5)
    broken = true
    const stale = await handler(get()) // STALE: served, revalidation renders the fallback
    expect(stale.headers.get('x-isr-cache')).toBe('STALE')
    expect(await stale.text()).toContain('widget ok')
    await tick(30)
    const after = await handler(get())
    expect(after.headers.get('x-isr-cache')).toBe('STALE')
    const html = await after.text()
    expect(html).toContain('widget ok')
    expect(html).not.toContain('fallback')
  })
})

describe('ISR answers the status a fallback asks for, and stores neither page', () => {
  for (const ssrMode of ['string', 'stream'] as const) {
    for (const [path, status, text] of [
      ['/gone', 404, 'gone'],
      ['/throws', 500, 'route error page'],
    ] as const) {
      it(`${ssrMode}: ${path} answers ${status}, every time (not stored)`, async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const handler = createServer({ routes: statusRoutes, config: { mode: 'isr', isr: { revalidate: 60 }, ssr: { mode: ssrMode } } })
        for (let i = 0; i < 2; i++) {
          const res = await handler(new Request(`http://localhost${path}`, { headers: { accept: 'text/html' } }))
          expect(res.status).toBe(status)
          expect(await res.text()).toContain(text)
          expect(res.headers.get('x-isr-cache')).not.toBe('HIT')
        }
      })
    }
  }
})

describe('ISR (stream) does not store a page whose fallback showed after its headers went out', () => {
  it('a boundary inside a late <Suspense> that fails: answered, not stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const LateFail = (async () => {
      await tick(2)
      if (fail) throw new Error('late widget failed')
      return h('p', { id: 'late' }, 'late ok')
    }) as unknown as ComponentFn
    const LatePage: ComponentFn = () =>
      h(
        'main',
        null,
        h(Suspense, { fallback: h('i', null, 'loading') }, h(ErrorBoundary, { fallback: () => h('p', { id: 'fb' }, 'fallback') }, h(LateFail, null))),
      )
    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
    const handler = createServer({ routes: [{ path: '/', component: LatePage }], config: { mode: 'isr', isr: { revalidate: 60 }, ssr: { mode: 'stream' } } })
    const first = await handler(get())
    expect(await first.text()).toContain('fallback')
    fail = false
    const second = await handler(get())
    expect(second.headers.get('x-isr-cache')).not.toBe('HIT')
    expect(await second.text()).toContain('late ok')
  })

  it('a component that fails after its boundary released a flush batch: the error page is swapped in, answered, not stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const Late: ComponentFn = () => {
      if (fail) throw new Error('late component failed')
      return h('p', { id: 'late' }, 'late ok')
    }
    const BigPage: ComponentFn = () =>
      h('main', null, ...Array.from({ length: 400 }, (_, i) => h('p', null, `row ${i} ${'x'.repeat(240)}`)), h(Late, null))
    const handler = createServer({
      routes: [{ path: '/', component: BigPage, errorComponent: RouteErrorPage }],
      config: { mode: 'isr', isr: { revalidate: 60 }, ssr: { mode: 'stream' } },
    })
    const first = await handler(get())
    expect(first.status).toBe(200)
    expect(await first.text()).toContain(',document.currentScript)</script>')
    fail = false
    const second = await handler(get())
    expect(second.headers.get('x-isr-cache')).not.toBe('HIT')
    expect(await second.text()).toContain('late ok')
  })

  it('a <Suspense> boundary that timed out on its fallback: answered, not stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let ms = 60
    const Slow = (async () => {
      await tick(ms)
      return h('p', { id: 'late' }, 'late ok')
    }) as unknown as ComponentFn
    const SlowPage: ComponentFn = () => h('main', null, h(Suspense, { fallback: h('i', null, 'loading') }, h(Slow, null)))
    const handler = createISRHandler(
      // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
      createHandler({ App: () => h(RouterView, null), routes: [{ path: '/', component: SlowPage }], mode: 'stream', suspenseTimeoutMs: 20 }),
      { revalidate: 60 },
    )
    expect(await (await handler(get())).text()).not.toContain('late ok')
    ms = 0
    const second = await handler(get())
    expect(second.headers.get('x-isr-cache')).toBe('MISS')
    expect(await second.text()).toContain('late ok')
    expect((await handler(get())).headers.get('x-isr-cache')).toBe('HIT')
  })
})
