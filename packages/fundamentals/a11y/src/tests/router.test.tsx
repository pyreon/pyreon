import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, type RouteRecord, RouterProvider, RouterView } from '@pyreon/router'
import { clearAnnouncements } from '../announce'
import { RouteAnnouncer, type RouteAnnouncerOptions } from '../router'

// announce() writes ~100ms after the call (see ANNOUNCE_DELAY_MS).
const nextFrame = (): Promise<void> => new Promise<void>((r) => setTimeout(r, 150))

function region(politeness: 'polite' | 'assertive' = 'polite'): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-pyreon-announcer="${politeness}"]`)
}

const noop = (): null => null
const routes: RouteRecord[] = [
  { path: '/', component: noop, meta: { title: 'Home' } },
  { path: '/about', component: noop, meta: { title: 'About' } },
  { path: '/raw', component: noop }, // no meta.title → path fallback
]

function mountAnnouncer(
  url: string,
  props: RouteAnnouncerOptions = {},
): { router: ReturnType<typeof createRouter>; dispose: () => void } {
  const router = createRouter({ routes, url })
  const dispose = mount(
    (
      <RouterProvider router={router}>
        <RouteAnnouncer {...props} />
      </RouterProvider>
    ),
    document.createElement('div'),
  )
  return { router, dispose }
}

let active: (() => void) | null = null

afterEach(() => {
  active?.()
  active = null
  clearAnnouncements()
})

describe('RouteAnnouncer / useRouteAnnouncer', () => {
  it('announces the destination route meta.title on navigation', async () => {
    const { router, dispose } = mountAnnouncer('/')
    active = dispose
    await router.push('/about')
    await nextFrame()
    expect(region()!.textContent).toBe('About')
  })

  it('falls back to "Navigated to <path>" when the route has no meta.title', async () => {
    const { router, dispose } = mountAnnouncer('/')
    active = dispose
    await router.push('/raw')
    await nextFrame()
    expect(region()!.textContent).toBe('Navigated to /raw')
  })

  it('uses a custom format callback', async () => {
    const { router, dispose } = mountAnnouncer('/', { format: (to) => `On ${to.meta.title}` })
    active = dispose
    await router.push('/about')
    await nextFrame()
    expect(region()!.textContent).toBe('On About')
  })

  it('skips the announcement when format returns null', async () => {
    const { router, dispose } = mountAnnouncer('/', { format: () => null })
    active = dispose
    await router.push('/about')
    await nextFrame()
    expect(region()).toBeNull() // no announce → no region was ever created
  })

  it('does NOT announce the initial route by default', async () => {
    const { dispose } = mountAnnouncer('/')
    active = dispose
    await nextFrame()
    expect(region()).toBeNull() // no navigation has happened yet
  })

  it('ignores a stale happy-dom hashchange echo from a prior pushState (guard installed)', async () => {
    // DETERMINISTIC form of a LOAD-DEPENDENT CI flake. happy-dom queues a
    // DEFERRED synthetic `hashchange` (a setTimeout) for any hash-changing
    // `history.pushState`/`replaceState` — real browsers never fire those.
    // In the wild the echo from one spec's `router.push('/about')` (a
    // hash-mode pushState) crosses the spec boundary only under CI/parallel
    // event-loop pressure, so the ORIGINAL failure does not reproduce on an
    // idle local machine. This spec forces the interleaving: queue the echo,
    // mount the announcer BEFORE it dispatches, then let real timers fire —
    // the structural-argument-as-bisect-proof pattern from
    // .agents/rules/testing.md (cross-tab Playwright specs).
    //
    // Without the setup.ts guard (`installHappyDomHashchangeEchoGuard`), the
    // echo reaches the fresh router's `hashchange` listener, runs the full
    // navigation pipeline to '/about', the announcer's afterEach fires, and
    // region() is non-null with 'About' — the observed flake shape.
    window.history.replaceState(null, '', '/') // known hash-less baseline
    window.history.pushState(null, '', '#/about') // queues the deferred echo
    const { dispose } = mountAnnouncer('/') // mount while the echo is pending
    active = dispose
    // Let happy-dom's deferred dispatch fire (it's a real setTimeout), then
    // give the announcer a frame in case it (wrongly) announced.
    await new Promise((r) => setTimeout(r, 50))
    await nextFrame()
    expect(region()).toBeNull() // the echo must NOT be treated as a traversal
  })

  it.each([
    ['is not announced', {}, null],
    ['is announced once with announceInitial', { announceInitial: true }, 'Slow'],
  ])('the first page that shows after the announcer is there %s', async (_, props, said) => {
    const spoken: string[] = []
    const router = createRouter({
      url: '/slow',
      routes: [
        { path: '/slow', component: noop, loader: () => new Promise((done) => setTimeout(done, 20)), meta: { title: 'Slow' } },
        { path: '/about', component: noop, meta: { title: 'About' } },
      ],
    })
    active = mount(
      (
        <RouterProvider router={router}>
          <RouteAnnouncer {...props} format={(to) => (spoken.push(String(to.meta.title)), String(to.meta.title))} />
          <RouterView />
        </RouterProvider>
      ),
      document.createElement('div'),
    )
    await new Promise((r) => setTimeout(r, 40))
    await nextFrame()
    expect(region()?.textContent ?? null).toBe(said)
    expect(spoken).toEqual(said ? [said] : [])
    await router.push('/about')
    await router.push('/slow')
    expect(spoken.slice(said ? 1 : 0)).toEqual(['About', 'Slow'])
  })

  it('a first page that was refused is announced when it shows after that', async () => {
    let isOpen = false
    const router = createRouter({ url: '/orders', routes: [{ path: '/orders', component: noop, beforeEnter: () => isOpen, meta: { title: 'Orders' } }] })
    active = mount(
      (
        <RouterProvider router={router}>
          <RouteAnnouncer />
          <RouterView announceRouteChanges={false} />
        </RouterProvider>
      ),
      document.createElement('div'),
    )
    await new Promise((r) => setTimeout(r, 10))
    expect(region()).toBeNull()
    isOpen = true
    expect(await router.push('/orders')).toBe('committed')
    await nextFrame()
    expect(region()?.textContent).toBe('Orders')
  })

  it('announces the initial route when announceInitial is set', async () => {
    const { dispose } = mountAnnouncer('/about', { announceInitial: true })
    active = dispose
    await nextFrame()
    expect(region()!.textContent).toBe('About')
  })

  it('respects the politeness option (assertive region)', async () => {
    const { router, dispose } = mountAnnouncer('/', { politeness: 'assertive' })
    active = dispose
    await router.push('/about')
    await nextFrame()
    expect(region('assertive')!.textContent).toBe('About')
    expect(region('polite')!.textContent).toBe('')
  })

  it('forwards clearAfterMs to announce (announcement is cleared after the delay)', async () => {
    const { router, dispose } = mountAnnouncer('/', { clearAfterMs: 200 })
    active = dispose
    await router.push('/about')
    await nextFrame()
    expect(region()!.textContent).toBe('About')
    await new Promise((r) => setTimeout(r, 250))
    expect(region()!.textContent).toBe('') // clearAfterMs reached announce()
  })

  it('removes the afterEach hook on unmount (nothing announced after dispose)', async () => {
    const { router, dispose } = mountAnnouncer('/')
    dispose() // unmount → onMount cleanup removes the afterEach hook
    await router.push('/about')
    await nextFrame()
    expect(region()).toBeNull() // hook gone → no announcement
  })
})
