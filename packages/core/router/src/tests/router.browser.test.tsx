import { h, onMount } from '@pyreon/core'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'

/**
 * Poll until `cond` holds, or fail after `timeoutMs`.
 *
 * For assertions that follow an ASYNCHRONOUS pipeline whose completion the
 * test cannot await directly — a fire-and-forget `void navigate(...)` behind a
 * browser event listener, say. A fixed number of `flush()` calls is a guess at
 * how many microtasks that pipeline needs; under CI contention the guess is
 * wrong and the failure looks like a product bug rather than a racing test.
 *
 * Polling is load-INDEPENDENT in the way that matters: it waits as long as the
 * work actually takes, and still fails in finite time if the work never
 * happens.
 */
const waitForDom = async (cond: () => boolean, timeoutMs = 5000): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    await flush()
    if (cond()) return
    if (Date.now() > deadline) throw new Error(`waitForDom: condition not met within ${timeoutMs}ms`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createRouter,
  defineSearch,
  Link,
  RouterProvider,
  RouterView,
  useIsActive,
  useLoaderData,
  useSearch,
} from '../index'
import { setActiveRouter } from '../router'
import { clearRouteAnnouncer } from '../announcer'

// Real-Chromium smoke suite for @pyreon/router.
//
// Runs in hash mode so each test mutates only `location.hash`, not the
// real browser URL path — keeps tests isolated from one another and from
// the vitest harness page. The recurring risk these tests close: happy-dom's
// `history.pushState` is a stub; real browsers fire `popstate`, update the
// address bar, and integrate with View Transitions. This suite exercises
// the real wiring.

const Home = () => h('div', { id: 'home' }, 'Home Page')
const About = () => h('div', { id: 'about' }, 'About Page')
const User = (props: Record<string, unknown>) => {
  const params = props.params as Record<string, string>
  return h('div', { id: 'user' }, `User: ${params.id}`)
}

// View Transitions are opt-in (`createRouter({ viewTransition: true })`); the
// tests that exercise them opt in. `commitNavigation` awaits
// `vt.updateCallbackDone`, so `await router.push()` resolves AFTER the DOM
// swap either way.
const routes = [
  { path: '/', component: Home },
  { path: '/about', component: About },
  { path: '/user/:id', component: User },
]

describe('router in real browser', () => {
  // Track unhandled promise rejections across each test so regressions
  // of the "Transition was skipped AbortError leaks as unhandled
  // rejection" bug fail loudly instead of silently polluting the run.
  const unhandledRejections: unknown[] = []
  const onUnhandledRejection = (e: PromiseRejectionEvent) => {
    unhandledRejections.push(e.reason)
    // Let vitest's own handler still see the event (so other unrelated
    // regressions still surface).
  }

  beforeEach(() => {
    // Reset hash so each test starts at '/'.
    window.location.hash = ''
    unhandledRejections.length = 0
    window.addEventListener('unhandledrejection', onUnhandledRejection)
  })

  afterEach(() => {
    window.removeEventListener('unhandledrejection', onUnhandledRejection)
    setActiveRouter(null)
    window.location.hash = ''
  })

  it('mounts the initial route and renders its component', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    expect(container.querySelector('#home')?.textContent).toBe('Home Page')
    unmount()
  })

  it('router.push() updates both the DOM and location.hash', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push('/about')
    await flush()

    expect(container.querySelector('#about')?.textContent).toBe('About Page')
    expect(container.querySelector('#home')).toBeNull()
    expect(window.location.hash).toBe('#/about')
    unmount()
  })

  it('resolves dynamic :params from the URL', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push('/user/42')
    await flush()
    expect(container.querySelector('#user')?.textContent).toBe('User: 42')

    await router.push('/user/99')
    await flush()
    expect(container.querySelector('#user')?.textContent).toBe('User: 99')
    unmount()
  })

  it('Link click triggers navigation without a full page load', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(
        RouterProvider,
        { router },
        h(
          'div',
          null,
          h(Link, { to: '/about', id: 'link' }, 'Go to about'),
          h(RouterView, {}),
        ),
      ),
    )

    const link = container.querySelector<HTMLAnchorElement>('#link')
    expect(link).not.toBeNull()
    link!.click()

    // Link's onClick calls router.push() which is async; give it a tick.
    await flush()

    expect(container.querySelector('#about')?.textContent).toBe('About Page')
    expect(window.location.hash).toBe('#/about')
    unmount()
  })

  it('a default navigation runs no view transition: the swap is synchronous and the new page takes clicks at once', async () => {
    // A view transition defers the swap to the browser's next frame, and while
    // the cross-fade runs the document is not hit-testable — a click lands on
    // the transition overlay, not on the page. That cost must be opted into
    // (`viewTransition: true`), never paid by every navigation by default.
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    expect(
      typeof (document as unknown as { startViewTransition?: unknown }).startViewTransition,
    ).toBe('function')

    const pushed = router.push('/about')
    // Microtasks only — no task boundary, no frame. The pipeline's own awaits
    // (guards, middleware, loaders) are microtasks, so a commit that does not
    // wait for the browser has swapped the DOM by now; a transition has not.
    for (let i = 0; i < 200; i++) await Promise.resolve()
    const swappedAfterPush = container.querySelector('#about') !== null
    await pushed
    expect(swappedAfterPush).toBe(true)

    const about = container.querySelector<HTMLElement>('#about')!
    const r = about.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    expect(hit === about || about.contains(hit)).toBe(true)
    unmount()
  })

  it('View Transitions API — `await router.push()` resolves AFTER the DOM swap', async () => {
    // Regression for the bug fixed alongside this PR:
    //   commitNavigation() was sync, so when the browser ran `doCommit`
    //   inside `startViewTransition(cb)`, `await router.push()` resolved
    //   BEFORE `cb` fired. Browser tests had to opt out of View
    //   Transitions per-route to stay deterministic.
    //
    // After the fix, commitNavigation awaits `vt.updateCallbackDone`;
    // `await router.push()` resolves once the DOM state is live (but
    // before the animation finishes, which would block 200-300ms).
    const router = createRouter({ routes, mode: 'hash', viewTransition: true })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    expect(container.querySelector('#home')).not.toBeNull()

    // Sanity: Chromium exposes the API this test exercises.
    expect(
      typeof (document as unknown as { startViewTransition?: unknown }).startViewTransition,
    ).toBe('function')

    await router.push('/about')
    // No polling — immediately after the await, the DOM MUST reflect
    // the new route. If this ever regresses, the rest of the suite
    // will fail too.
    expect(container.querySelector('#about')?.textContent).toBe('About Page')
    expect(container.querySelector('#home')).toBeNull()
    unmount()
  })

  it('popstate (browser back/forward) navigates', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push('/about')
    await flush()
    expect(container.querySelector('#about')).not.toBeNull()

    // Simulate user pressing back: reset hash + dispatch hashchange.
    // Hash mode listens to `hashchange` — mirrors real browser behavior.
    window.location.hash = '#/'
    window.dispatchEvent(new HashChangeEvent('hashchange'))

    // A single `flush()` is NOT enough here, and the reason is a real
    // behaviour change rather than test flake: browser Back/Forward used to be
    // a synchronous `currentPath.set(getCurrentLocation())`, and now runs the
    // FULL navigation pipeline — loaders, guards, blockers, afterEach, scroll,
    // title. `handleBrowserNav` fires it as `void navigate(...).then(...)`,
    // fire-and-forget, so the commit lands some indeterminate number of
    // microtasks later.
    //
    // Waiting one flush and asserting therefore RACES the pipeline: it wins on
    // an idle machine and loses on a loaded CI runner, which is exactly how it
    // failed — 3/3 retries, `expected undefined to be 'Home Page'`. Poll for
    // the outcome instead, bounded, so the test waits as long as the pipeline
    // needs and still fails in finite time if the navigation never commits.
    await waitForDom(() => container.querySelector('#home') !== null)

    expect(container.querySelector('#home')?.textContent).toBe('Home Page')
    expect(container.querySelector('#about')).toBeNull()
    unmount()
  })

  it('useIsActive() reactively flips when the route changes', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const ActiveBadge = () => {
      const isAbout = useIsActive('/about', { exact: true })
      return h('span', { id: 'badge' }, () => (isAbout() ? 'on-about' : 'off-about'))
    }
    const { container, unmount } = mountInBrowser(
      h(
        RouterProvider,
        { router },
        h('div', null, h(ActiveBadge, {}), h(RouterView, {})),
      ),
    )
    expect(container.querySelector('#badge')?.textContent).toBe('off-about')

    await router.push('/about')
    await flush()
    expect(container.querySelector('#badge')?.textContent).toBe('on-about')

    await router.push('/')
    await flush()
    expect(container.querySelector('#badge')?.textContent).toBe('off-about')
    unmount()
  })

  it('beforeEnter guard returning false blocks navigation (DOM unchanged)', async () => {
    const guardedRoutes = [
      { path: '/', component: Home },
      {
        path: '/protected',
        component: About,
        beforeEnter: () => false,

      },
    ]
    const router = createRouter({ routes: guardedRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    expect(container.querySelector('#home')).not.toBeNull()

    await router.push('/protected')
    await flush()
    // Still on home — guard blocked.
    expect(container.querySelector('#home')).not.toBeNull()
    expect(container.querySelector('#about')).toBeNull()
    unmount()
  })

  it('beforeEnter guard returning a string redirects', async () => {
    const Redirected = () => h('div', { id: 'redirected' }, 'Redirected')
    const guardRedirect = [
      { path: '/', component: Home },
      {
        path: '/old',
        component: About,
        beforeEnter: () => '/new',

      },
      { path: '/new', component: Redirected },
    ]
    const router = createRouter({ routes: guardRedirect, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push('/old')
    await flush()
    expect(container.querySelector('#redirected')?.textContent).toBe('Redirected')
    unmount()
  })

  it('static `redirect` field on route record forwards', async () => {
    const Target = () => h('div', { id: 'tgt' }, 'Target')
    const redirRoutes = [
      { path: '/', component: Home },
      { path: '/source', redirect: '/target', component: Home },
      { path: '/target', component: Target },
    ]
    const router = createRouter({ routes: redirRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    await router.push('/source')
    await flush()
    expect(container.querySelector('#tgt')?.textContent).toBe('Target')
    unmount()
  })

  it('route loader runs before component renders; useLoaderData reads the result', async () => {
    const seen: string[] = []
    const Profile = () => {
      const data = useLoaderData<{ user: string }>()
      seen.push(`render:${data().user}`)
      return h('div', { id: 'profile' }, () => `User: ${data().user}`)
    }
    const loaderRoutes = [
      { path: '/', component: Home },
      {
        path: '/profile',
        component: Profile,
        loader: async () => {
          await Promise.resolve()
          seen.push('loader')
          return { user: 'Alice' }
        },

      },
    ]
    const router = createRouter({ routes: loaderRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    await router.push('/profile')
    await flush()

    expect(container.querySelector('#profile')?.textContent).toBe('User: Alice')
    // Loader runs before render.
    expect(seen[0]).toBe('loader')
    unmount()
  })

  it('useSearch reads the typed search and follows a push', async () => {
    const Search = () => {
      const search = useSearch<{ q: string }>()

      return h('div', { id: 'q' }, () => `q=${search().q}`)
    }
    const searchRoutes = [
      { path: '/', component: Home },
      { path: '/search', component: Search, search: defineSearch((raw) => ({ q: raw.q ?? '' })) },
    ]
    const router = createRouter({ routes: searchRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    await router.push('/search?q=hello')
    await flush()
    expect(container.querySelector('#q')?.textContent).toBe('q=hello')

    await router.push('/search?q=world')
    await flush()
    expect(container.querySelector('#q')?.textContent).toBe('q=world')
    unmount()
  })

  it('named navigation: router.push({ name, params }) resolves to URL', async () => {
    const namedRoutes = [
      { path: '/', component: Home },
      { path: '/user/:id', component: User, name: 'user' },
    ]
    const router = createRouter({ routes: namedRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push({ name: 'user', params: { id: '7' } })
    await flush()
    expect(container.querySelector('#user')?.textContent).toBe('User: 7')
    expect(window.location.hash).toBe('#/user/7')
    unmount()
  })

  it('catch-all wildcard route renders for unknown paths', async () => {
    const NotFound = () => h('div', { id: 'nf' }, 'Not found')
    const wildcardRoutes = [
      { path: '/', component: Home },
      { path: '*', component: NotFound },
    ]
    const router = createRouter({ routes: wildcardRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    await router.push('/totally/does/not/exist')
    await flush()
    expect(container.querySelector('#nf')).not.toBeNull()
    unmount()
  })

  it('Link with replace=true does NOT add to history', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(
        RouterProvider,
        { router },
        h(
          'div',
          null,
          h(Link, { to: '/about', id: 'l1' }, 'about'),
          h(Link, { to: '/', id: 'l2', replace: true }, 'home-replace'),
          h(RouterView, {}),
        ),
      ),
    )

    container.querySelector<HTMLAnchorElement>('#l1')!.click()
    await flush()
    expect(container.querySelector('#about')).not.toBeNull()

    // A replace navigation adds no history entry. Counted on the writes, not
    // `history.length` (Chromium caps it at 50, so a shared tab stops moving).
    const push = vi.spyOn(window.history, 'pushState')
    const replace = vi.spyOn(window.history, 'replaceState')
    container.querySelector<HTMLAnchorElement>('#l2')!.click()
    await flush()
    expect(container.querySelector('#home')).not.toBeNull()
    expect(push).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalled()
    push.mockRestore()
    replace.mockRestore()
    unmount()
  })

  it('rapid push() calls — only the final destination wins, no unhandled rejections', async () => {
    // Each push() starts a new ViewTransition. The older in-flight
    // transition(s) get skipped, which makes their `.ready` and
    // `.finished` promises reject with `AbortError: Transition was
    // skipped`. The router installs `.catch(() => {})` on both so the
    // rejections don't escape. This test asserts both contracts:
    //   1. Final destination resolves correctly.
    //   2. `window.onunhandledrejection` fires zero times.
    const router = createRouter({ routes, mode: 'hash', viewTransition: true })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    // Don't await — fire all three before any has settled.
    const p1 = router.push('/about')
    const p2 = router.push('/user/1')
    const p3 = router.push('/user/2')
    await Promise.all([p1, p2, p3])
    await flush()

    // Final destination resolves and renders.
    expect(container.querySelector('#user')?.textContent).toBe('User: 2')
    expect(container.querySelector('#about')).toBeNull()
    expect(window.location.hash).toBe('#/user/2')

    // Give the microtask queue a chance to surface any leaked rejection.
    await new Promise<void>((r) => setTimeout(r, 50))
    expect(unhandledRejections).toEqual([])
    unmount()
  })

  it('await router.replace() resolves after DOM swap (same VT contract as push)', async () => {
    // `push` and `replace` both go through `navigate()` which awaits
    // `commitNavigation()`. This test locks in that the DOM-after-await
    // contract holds for replace() too — so a future refactor that
    // splits their code paths can't silently regress one without the
    // other.
    const router = createRouter({ routes, mode: 'hash', viewTransition: true })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    expect(container.querySelector('#home')).not.toBeNull()

    await router.replace('/about')
    // Immediate — no polling, no flush(). If the VT await chain skips
    // replace(), this assertion fails.
    expect(container.querySelector('#about')?.textContent).toBe('About Page')
    expect(container.querySelector('#home')).toBeNull()
    unmount()
  })

  // ── Lock-in for the layout-remount loop fix (PR #406) ──────────────────────
  //
  // Pre-fix `RouterView`'s reactive child accessor read `_loadingSignal()` and
  // the full `currentRoute` snapshot directly. Each navigation flow writes
  // `_loadingSignal` at least twice (start tick + end tick) and writes
  // `currentPath` once via `commitNavigation`. Any of those writes re-emitted
  // the reactive child, and `mountReactive`'s teardown-then-mount cleanup
  // remounted the entire matched-component subtree on each emission. So a
  // single `router.push()` produced 2-3+ mounts of the destination component
  // (instead of 1) — the "layout double/triple mount" loop.
  //
  // The fix routes the structural decision through a single
  // `computed<DepthEntry>` keyed on `(rec, comp, errored, route)` reference
  // equality. Within-navigation `_loadingSignal` ticks don't change
  // `currentRoute` (it's `computed` memoized on `currentPath`), so the
  // structural emission stays at exactly one per navigation.
  //
  // This test instruments a counter inside the destination component's
  // `onMount` — an inflated count after a single `await router.push()` would
  // mean the loop is back. Bisect-verifies against the structural decoupling
  // commit: reverting that commit pushes the count to ≥ 2 and this assertion
  // fails.
  it('a single router.push() mounts the destination component exactly once (loop-prevention regression)', async () => {
    let aboutMountCount = 0
    const InstrumentedAbout = () => {
      onMount(() => {
        aboutMountCount++
      })
      return h('div', { id: 'about-instrumented' }, 'About Page')
    }
    const localRoutes = [
      { path: '/', component: Home },
      { path: '/about', component: InstrumentedAbout },
    ]
    const router = createRouter({ routes: localRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    // Sanity: starting at /, About is not yet mounted.
    expect(aboutMountCount).toBe(0)
    expect(container.querySelector('#about-instrumented')).toBeNull()

    await router.push('/about')
    await flush()

    // The structural decoupling fix means a single navigation produces a
    // single emission at this depth. If `RouterView` ever reverts to reading
    // `_loadingSignal` reactively, every loadingSignal tick during the
    // navigate flow will remount the destination subtree and this count
    // jumps to 2 or 3.
    expect(container.querySelector('#about-instrumented')?.textContent).toBe('About Page')
    expect(aboutMountCount).toBe(1)

    // And navigating BACK to / + forward again to /about produces exactly
    // one more mount — covers the case where stale subscribers from a prior
    // mount could double-fire across navigations.
    await router.push('/')
    await flush()
    await router.push('/about')
    await flush()
    expect(aboutMountCount).toBe(2)

    expect(unhandledRejections).toEqual([])
    unmount()
  })

  // ─── Route announcer (a11y) ────────────────────────────────────────────────
  describe('route announcer (a11y)', () => {
    afterEach(() => clearRouteAnnouncer())

    const region = () => document.querySelector('[data-pyreon-route-announcer]')
    const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

    it('announces the new page to a polite live region on navigation', async () => {
      document.title = '' // force the pathname fallback for a deterministic assertion
      const router = createRouter({ routes, mode: 'hash' })
      const { unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, {})))
      await flush()

      await router.push('/about')
      await flush()
      await nextFrame() // the announcer writes on the next frame

      const el = region()
      expect(el).not.toBeNull()
      expect(el?.getAttribute('aria-live')).toBe('polite')
      expect(el?.getAttribute('role')).toBe('status')
      expect(el?.textContent).toBe('/about')
      unmount()
    })

    it('does NOT announce the initial page load', async () => {
      document.title = ''
      const router = createRouter({ routes, mode: 'hash' })
      const { unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, {})))
      await flush()
      await nextFrame()
      // No navigation → the region is never created (lazy on first announce).
      expect(region()).toBeNull()
      unmount()
    })

    it('does NOT announce a same-path (query-only) change', async () => {
      document.title = ''
      const router = createRouter({ routes, mode: 'hash' })
      const { unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, {})))
      await flush()
      await router.push('/?q=1') // path is still '/'
      await flush()
      await nextFrame()
      expect(region()).toBeNull()
      unmount()
    })

    it('opts out with announceRouteChanges={false}', async () => {
      document.title = ''
      const router = createRouter({ routes, mode: 'hash' })
      const { unmount } = mountInBrowser(
        h(RouterProvider, { router }, h(RouterView, { announceRouteChanges: false })),
      )
      await flush()
      await router.push('/about')
      await flush()
      await nextFrame()
      expect(region()).toBeNull()
      unmount()
    })
  })
})

// ─── Browser-navigation pipeline (real history traversal) ────────────────────
//
// Real-Chromium coverage for the popstate/hashchange → full-pipeline fix.
// happy-dom can't exercise the REAL history stack (`history.back()` /
// `history.go()` with real traversal events); these specs do.
describe('browser traversal runs the navigation pipeline (real history)', () => {
  const flushMs = (ms: number) => new Promise((r) => setTimeout(r, ms))

  /**
   * Poll until `pred` holds, or fail with `label` after `budgetMs`.
   *
   * A real browser Back is not a state write — Chromium fires popstate on its
   * own schedule and the router then runs the FULL navigation pipeline
   * (loaders, guards, blockers, afterEach, scroll, title). A fixed
   * `flushMs(150)` therefore encodes a guess about how long that takes on the
   * current machine, and it flaked in CI: `expected '/about' to be '/posts'` —
   * the assertion simply ran before the pipeline finished. The same suite
   * passes 46/46 locally, which is what a load-dependent timing flake looks
   * like.
   *
   * The budget is deliberately generous. It is a BACKSTOP, not a delay: a
   * passing case costs one poll interval, so a large budget makes the test
   * slower only when it is about to fail anyway.
   */
  const waitUntil = async (
    pred: () => boolean,
    label: string,
    budgetMs = 4000,
  ): Promise<void> => {
    const deadline = Date.now() + budgetMs
    while (Date.now() < deadline) {
      if (pred()) return
      await flushMs(20)
    }
    throw new Error(`waitUntil timed out after ${budgetMs}ms: ${label}`)
  }

  it('history.back() re-runs the loader so useLoaderData is populated after Back', async () => {
    let loaderRuns = 0
    const Posts = () => {
      const data = useLoaderData<{ n: number } | undefined>()
      return h('div', { id: 'posts' }, () => `posts:${data() ? data()!.n : 'MISSING'}`)
    }
    const backRoutes = [
      { path: '/', component: Home },
      {
        path: '/posts',
        component: Posts,
        loader: async () => {
          loaderRuns++
          return { n: loaderRuns }
        },
        gcTime: 0,
      },
      { path: '/about', component: About },
    ]
    const router = createRouter({ routes: backRoutes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )

    await router.push('/posts')
    await flush()
    expect(container.querySelector('#posts')?.textContent).toBe('posts:1')

    await router.push('/about')
    await flush()
    expect(container.querySelector('#about')).not.toBeNull()

    // REAL browser Back — Chromium fires hashchange (and popstate) itself.
    window.history.back()
    await waitUntil(
      () => router.currentRoute().path === '/posts' && loaderRuns === 2,
      'Back to settle on /posts with the loader re-run',
    )
    await flush()

    expect(router.currentRoute().path).toBe('/posts')
    // Pre-fix: loader never re-ran and its data had been pruned on leave —
    // the component rendered 'posts:MISSING'.
    expect(loaderRuns).toBe(2)
    expect(container.querySelector('#posts')?.textContent).toBe('posts:2')
    unmount()
  })

  it('a blocker cancels history.back() and restores the URL + position (history.go path)', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { container, unmount } = mountInBrowser(
      h(RouterProvider, { router }, h(RouterView, {})),
    )
    // @vitest/browser runs every `it()` in ONE persistent page, so the real
    // history STACK carries over between tests. Push a KNOWN base ('/') before
    // the target so `history.back()` lands deterministically on it (rather than
    // on a stale entry a previous test left in the back-stack). `push('/')`
    // truncates any forward entries and stamps a fresh `__pyreonIdx`.
    await router.push('/')
    await flush()
    await router.push('/about')
    await flush()
    expect(window.location.hash).toBe('#/about')

    // Block everything (registered directly — the hook needs component setup)
    const block = () => true
    ;(router as unknown as { _blockers: Set<() => boolean> })._blockers.add(block)

    window.history.back()
    // NOT converted to waitUntil, deliberately. This asserts that a blocked
    // traversal changes NOTHING, so the expected end state is identical to the
    // start state — any predicate would pass instantly, before Chromium had
    // even moved the URL, and the test would assert nothing at all. A fixed
    // wait is the only honest option for "prove the absence of a change"; the
    // budget is raised from 250ms because it must cover the traversal event,
    // the pipeline, AND the restoring go() round-trip.
    await flushMs(1200)

    // Route unchanged, URL restored to the blocked-from path.
    expect(router.currentRoute().path).toBe('/about')
    expect(window.location.hash).toBe('#/about')
    expect(container.querySelector('#about')).not.toBeNull()

    // Unblock — Back now works, and the history stack is intact (go(-1)
    // lands on '/', proving the blocked traversal didn't rewrite entries).
    ;(router as unknown as { _blockers: Set<() => boolean> })._blockers.delete(block)
    window.history.back()
    await waitUntil(() => router.currentRoute().path === '/', 'Back to settle on /')
    await flush()
    expect(router.currentRoute().path).toBe('/')
    expect(container.querySelector('#home')).not.toBeNull()
    unmount()
  })

  it('afterEach fires on real Back (announcer pipeline)', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, {})))
    // Push a known base ('/') under the target so the persistent-page history
    // stack can't make `history.back()` land on a previous test's entry (see
    // the blocker spec above).
    await router.push('/')
    await flush()
    await router.push('/about')
    await flush()

    const seen: string[] = []
    router.afterEach((to) => seen.push(to.path))

    window.history.back()
    await waitUntil(() => seen.length > 0, 'afterEach to fire for the traversal')
    expect(seen).toEqual(['/'])
    unmount()
  })

  it('push()/replace() resolve with NavigationResult', async () => {
    const router = createRouter({ routes, mode: 'hash' })
    const { unmount } = mountInBrowser(h(RouterProvider, { router }, h(RouterView, {})))

    await expect(router.push('/about')).resolves.toBe('committed')

    router.beforeEach(() => false)
    await expect(router.push('/user/1')).resolves.toBe('cancelled')
    expect(router.currentRoute().path).toBe('/about')
    unmount()
  })
})
