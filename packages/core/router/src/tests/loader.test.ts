import {
  hydrateLoaderData,
  prefetchLoaderData,
  serializeLoaderData,
  stringifyLoaderData,
} from '../loader'
import { preloadRoute } from '../server-loaders'
import { createRouter, setActiveRouter, useIsActive, useSearchParams } from '../router'
import { lazy } from '../types'
import type { RouteRecord, RouterInstance } from '../types'

const Home = () => null
const About = () => null
const User = () => null

// ─── serializeLoaderData / hydrateLoaderData round-trip edge cases ────────────

describe('loader data serialization — edge cases', () => {
  test('serializes multiple route loaders', async () => {
    const routes: RouteRecord[] = [
      {
        path: '/admin',
        component: Home,
        loader: async () => 'admin-data',
        children: [
          {
            path: 'users',
            component: About,
            loader: async () => 'users-data',
          },
        ],
      },
    ]
    const router = createRouter({ routes, url: '/admin/users' }) as RouterInstance
    await prefetchLoaderData(router, '/admin/users')

    const serialized = serializeLoaderData(router)
    expect(serialized['/admin']).toBe('admin-data')
    expect(serialized.users).toBe('users-data')
  })

  test('hydrate ignores paths not in current route matched', () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      { path: '/page', component: About, loader: async () => [] },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    // Hydrate with data for a path that is NOT currently matched
    hydrateLoaderData(router, { '/page': 'should-be-ignored' })
    expect(router._loaderData.size).toBe(0)
  })

  test('hydrate with non-object values is no-op', () => {
    const routes: RouteRecord[] = [{ path: '/', component: Home }]
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    // These should not throw
    hydrateLoaderData(router, null as unknown as Record<string, unknown>)
    hydrateLoaderData(router, undefined as unknown as Record<string, unknown>)
    hydrateLoaderData(router, 42 as unknown as Record<string, unknown>)
    expect(router._loaderData.size).toBe(0)
  })

  // In a browser, markup with `id="__PYREON_LOADER_DATA__"` makes the global
  // that element (named access on Window) on a page whose inline script was not
  // written. An element is an object, and can carry an own property under a
  // route path. Only an object literal (what the inline script evaluates to)
  // is loader data.
  test('hydrate ignores an object that is not an object literal (window named access)', () => {
    const routes: RouteRecord[] = [{ path: '/page', component: About, loader: async () => 'client' }]
    const router = createRouter({ routes, url: '/page' }) as RouterInstance
    const shadow = Object.assign(document.createElement('div'), { '/page': 'from-element' })

    expect(hydrateLoaderData(router, shadow)).toBe(false)
    expect(hydrateLoaderData(router, ['/page'])).toBe(false)
    expect(router._loaderData.size).toBe(0)
  })

  test('hydrate accepts an object literal, and says so', () => {
    const routes: RouteRecord[] = [{ path: '/page', component: About, loader: async () => 'client' }]
    const literal = createRouter({ routes, url: '/page' }) as RouterInstance
    expect(hydrateLoaderData(literal, { '/page': 'server' })).toBe(true)
    expect(literal._loaderData.size).toBe(1)
  })

  // `<iframe name="__PYREON_LOADER_DATA__" src="https://other.example">` makes
  // the global a cross-origin WindowProxy: its prototype reads as `null` and
  // reading any key throws SecurityError, so the app never hydrated. happy-dom
  // has no cross-origin frames; a null-prototype Proxy whose key reads throw
  // stands in (`client-named-access.browser.test.ts` uses a real one).
  test('hydrate refuses, without throwing, a null-prototype object (a cross-origin frame)', () => {
    const routes: RouteRecord[] = [{ path: '/page', component: About, loader: async () => 'client' }]
    const router = createRouter({ routes, url: '/page' }) as RouterInstance
    const securityError = () => {
      throw new DOMException('Blocked a frame from accessing a cross-origin frame.', 'SecurityError')
    }
    const crossOrigin = new Proxy(Object.create(null) as object, {
      get: securityError,
      getOwnPropertyDescriptor: securityError,
      has: securityError,
    })
    const throwingProto = new Proxy({}, { getPrototypeOf: securityError })

    expect(hydrateLoaderData(router, crossOrigin)).toBe(false)
    expect(hydrateLoaderData(router, throwingProto)).toBe(false)
    expect(hydrateLoaderData(router, Object.assign(Object.create(null) as object, { '/page': 'x' }))).toBe(false)
    expect(router._loaderData.size).toBe(0)
  })

  test('round-trip with complex data types', async () => {
    const complexData = {
      items: [
        { id: 1, name: 'Item 1' },
        { id: 2, name: 'Item 2' },
      ],
      meta: { total: 2, page: 1 },
      nested: { deep: { value: true } },
    }
    const routes: RouteRecord[] = [
      { path: '/data', component: Home, loader: async () => complexData },
    ]
    const ssrRouter = createRouter({ routes, url: '/data' }) as RouterInstance
    await prefetchLoaderData(ssrRouter, '/data')

    const serialized = serializeLoaderData(ssrRouter)
    const clientRouter = createRouter({ routes, url: '/data' }) as RouterInstance
    hydrateLoaderData(clientRouter, serialized)

    const values = Array.from(clientRouter._loaderData.values())
    expect(values[0]).toEqual(complexData)
  })

  test('prefetchLoaderData does NOT clobber router._abortController', async () => {
    // Regression: `prefetchLoaderData` used to overwrite
    // `router._abortController` with its own fresh controller. Hovering
    // a <Link> during an in-flight navigation destroyed the nav's
    // abort capability — subsequent navigations couldn't cancel the
    // first one. Fix: prefetch uses a LOCAL controller.
    const routes: RouteRecord[] = [{ path: '/data', component: Home, loader: async () => 'ok' }]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    const navController = new AbortController()
    router._abortController = navController
    await prefetchLoaderData(router, '/data')
    // Prefetch finished; nav's controller must be untouched.
    expect(router._abortController).toBe(navController)
    expect(navController.signal.aborted).toBe(false)
  })

  test('prefetchLoaderData passes AbortSignal to loaders', async () => {
    let receivedSignal: AbortSignal | undefined
    const routes: RouteRecord[] = [
      {
        path: '/data',
        component: Home,
        prefetchLoader: true,
        loader: async ({ signal }) => {
          receivedSignal = signal
          return 'ok'
        },
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    await prefetchLoaderData(router, '/data')
    expect(receivedSignal).toBeDefined()
    expect(receivedSignal).toBeInstanceOf(AbortSignal)
  })

  test('prefetchLoaderData skips routes without loaders', async () => {
    const routes: RouteRecord[] = [
      {
        path: '/admin',
        component: Home,
        children: [
          { path: 'users', component: About }, // no loader
        ],
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    await prefetchLoaderData(router, '/admin/users')
    expect(router._loaderData.size).toBe(0)
  })
})

// ─── M2.2 — stringifyLoaderData ────────────────────────────────────────────

describe('stringifyLoaderData (M2.2)', () => {
  // Bisect-load-bearing: revert the replacer (use bare `JSON.stringify(d).replace(/<\//g, '<\\/')`)
  // → the function-strip + circular-error specs fail. The bare-strings-only spec
  // would still pass since JSON.stringify also drops function values for objects.

  test('strips function values silently', () => {
    const json = stringifyLoaderData({
      '/home': { data: 1, fn: () => {} },
    })
    expect(json).not.toContain('fn')
    expect(json).toContain('"data":1')
  })

  test('strips symbol values silently', () => {
    const json = stringifyLoaderData({
      '/home': { data: 1, sym: Symbol('x') as unknown as string },
    })
    expect(json).not.toContain('sym')
    expect(json).toContain('"data":1')
  })

  test('throws Pyreon-prefixed error on circular reference naming the offending key', () => {
    interface Cyclic {
      data: number
      self?: Cyclic
    }
    const cyclic: Cyclic = { data: 1 }
    cyclic.self = cyclic
    expect(() => stringifyLoaderData({ '/posts/1': cyclic })).toThrow(
      /\[Pyreon\] Loader returned circular reference/,
    )
    // The error names the path: `/posts/1.self` (or similar).
    expect(() => stringifyLoaderData({ '/posts/1': cyclic })).toThrow(/\/posts\/1/)
  })

  test('escapes </script> to prevent script-tag escape', () => {
    const json = stringifyLoaderData({
      '/home': { html: '</script><script>alert(1)' },
    })
    // The `<` class is neutralised to `\\u003C` (supersedes the old `</`-only
    // escape — see the dedicated security describe block below). Invariant
    // preserved: no raw `</script>` (or `<script`) can survive into the tag.
    expect(json).not.toContain('</script>')
    expect(json).not.toContain('<script>')
    expect(json).toContain('\\u003C')
  })

  test('passes plain data through unchanged', () => {
    const json = stringifyLoaderData({
      '/posts': [{ id: 1, title: 'A' }],
      '/about': { count: 42 },
    })
    expect(JSON.parse(json)).toEqual({
      '/posts': [{ id: 1, title: 'A' }],
      '/about': { count: 42 },
    })
  })

  test('toJSON returning a primitive — detectCycle short-circuits (line 140 coverage)', () => {
    // `Date` is the canonical example: toJSON returns a string. The cycle
    // detector must respect this so a Date doesn't look like an "object
    // with cycles to its own ancestors" (which it never has — the toJSON
    // primitive can't carry references). Any object with a primitive-
    // returning toJSON exercises the line-140 early-return.
    const d = new Date(2026, 0, 1)
    const json = stringifyLoaderData({ '/now': { when: d } })
    // Should NOT throw; the Date serializes to its ISO string.
    expect(json).toContain('"when":')
    // Custom toJSON returning a non-Date primitive — same path.
    const x = {
      toJSON() {
        return 42
      },
    }
    expect(() => stringifyLoaderData({ '/x': x })).not.toThrow()
    expect(stringifyLoaderData({ '/x': x })).toContain('42')
  })

  test('shared (DAG) references serialize — only true cycles throw', () => {
    // BEHAVIOUR CHANGE (intentional, bug fix). Previously the all-seen
    // WeakSet threw "circular reference" on ANY object visited twice — a
    // shared reference (DAG), not a cycle. That 500'd the SSR response for
    // extremely common loader payloads (an ORM returning the same instance
    // twice). The original code's own comment anticipated this remedy:
    // "if this becomes too aggressive, relax with a post-visit drop
    // instead of WeakSet" — which is exactly what ancestor-path detection
    // does. Strictly more permissive: inputs that throw before now succeed;
    // inputs that worked are unchanged; real cycles still throw.
    const shared = [1, 2, 3]
    const json = stringifyLoaderData({ '/a': shared, '/b': shared })
    expect(JSON.parse(json)).toEqual({ '/a': [1, 2, 3], '/b': [1, 2, 3] })

    // Canonical real-world shape: one user object referenced twice.
    const user = { id: 7, name: 'Ada' }
    const post = stringifyLoaderData({ '/posts/1': { author: user, lastEditor: user } })
    expect(JSON.parse(post)).toEqual({
      '/posts/1': { author: { id: 7, name: 'Ada' }, lastEditor: { id: 7, name: 'Ada' } },
    })

    // Diamond: same node reachable via two paths, no cycle.
    const leaf = { v: 1 }
    const diamond = stringifyLoaderData({ '/d': { left: { leaf }, right: { leaf } } })
    expect(JSON.parse(diamond)).toEqual({
      '/d': { left: { leaf: { v: 1 } }, right: { leaf: { v: 1 } } },
    })
  })

  test('still throws on a true cycle through a shared-looking path', () => {
    // A shared ref that ALSO closes a cycle must still throw.
    interface N {
      id: number
      next?: N
    }
    const a: N = { id: 1 }
    const b: N = { id: 2 }
    a.next = b
    b.next = a // real cycle
    expect(() => stringifyLoaderData({ '/x': { a, b } })).toThrow(
      /\[Pyreon\] Loader returned circular reference/,
    )
  })

  test('empty record produces empty object JSON', () => {
    expect(stringifyLoaderData({})).toBe('{}')
  })
})

// ─── stringifyLoaderData — inline-<script> context escaping (security) ────────
// Exploit assertion for the script-data-double-escaped bypass: escaping ONLY
// `</` is insufficient because the HTML tokenizer enters that state on `<!--`
// followed by `<script` — NEITHER token contains a slash — so `<!--<script>`
// in a loader value survived verbatim and corrupted the inline-script boundary
// (hydration DoS; XSS-adjacent). The store-state twin (`__PYREON_STORE_STATE__`
// at render-page.ts:232) routes through this SAME helper, so it is covered by
// construction — asserted below.
//
// Bisect-verified: revert loader.ts to `JSON.stringify(d, replacer).replace(/<\//g, '<\\/')`
// → "neutralises <!--<script>" fails (raw `<!--<script>` present in the embedded
// tag) and "escapes the < class" fails; the U+2028 spec fails against the same
// revert. Restore → all pass.
describe('stringifyLoaderData — inline-<script> context escaping (security)', () => {
  const SCRIPT_OPEN = '<' + 'script'
  const SCRIPT_CLOSE = '</' + 'script>'
  const COMMENT_OPEN = '<' + '!--'

  // Embed exactly as the framework does (html.ts:94 / render-page.ts:218).
  const wrap = (json: string) => `<script>window.__PYREON_LOADER_DATA__=${json}</script>`

  test('neutralises <!--<script> (the </-only bypass) — no raw < survives', () => {
    const payload = { '/home': { html: '<!--<script>alert(1)//' } }
    const json = stringifyLoaderData(payload)
    const tag = wrap(json)
    // The three dangerous raw sequences must NOT appear in the SERIALIZED data.
    // (They can only occur in our own `<script>…</script>` wrapper, never from data.)
    const body = json // the data blob alone — no framework wrapper tokens here
    expect(body).not.toContain(COMMENT_OPEN)
    expect(body).not.toContain(SCRIPT_OPEN)
    expect(body).not.toContain(SCRIPT_CLOSE)
    // Belt-and-braces: the assembled tag has exactly the two boundary tokens we
    // wrote (opening `<script>` + closing `</script>`), and no others injected
    // by the data.
    expect(tag.match(/<script/g)?.length).toBe(1)
    expect(tag.match(/<\/script>/g)?.length).toBe(1)
    expect(tag).not.toContain(COMMENT_OPEN)
  })

  test('escapes the < class (</script>, lone </, <script) to \\u003C', () => {
    const payload = { '/x': { a: SCRIPT_CLOSE, b: '</', c: SCRIPT_OPEN } }
    const json = stringifyLoaderData(payload)
    expect(json).not.toContain('<')
    expect(json).toContain('\\u003C')
    // Superset check: the old `</` escape target is gone too.
    expect(json).not.toContain('</')
  })

  test('data round-trips byte-identical through JSON.parse', () => {
    // The escaped form parses back to the ORIGINAL characters — only the
    // serialized representation is neutralised, never the hydrated data.
    const payload = {
      '/home': { html: '<!--<script>alert(1)</script>', frag: '</ol> & <b>x</b>' },
    }
    const json = stringifyLoaderData(payload)
    expect(JSON.parse(json)).toEqual(payload)
  })

  test('escapes raw U+2028 / U+2029 line terminators (JS SyntaxError otherwise)', () => {
    const LS = String.fromCharCode(0x2028)
    const PS = String.fromCharCode(0x2029)
    const json = stringifyLoaderData({ '/home': { msg: `a${LS}b${PS}c` } })
    // Raw separators must be gone from the serialized string...
    expect(json).not.toContain(LS)
    expect(json).not.toContain(PS)
    expect(json).toContain('\\u2028')
    expect(json).toContain('\\u2029')
    // ...but round-trip to the original characters.
    expect(JSON.parse(json)).toEqual({ '/home': { msg: `a${LS}b${PS}c` } })
  })

  test('store-state twin is the SAME helper — covered by construction', () => {
    // render-page.ts serializes `__PYREON_STORE_STATE__` via stringifyLoaderData
    // too, so a hostile store value gets the identical neutralisation.
    const storeState = { counter: { value: '<!--<script>alert(1)//' } }
    const tag = `<script>window.__PYREON_STORE_STATE__=${stringifyLoaderData(storeState)}</script>`
    expect(tag.match(/<script/g)?.length).toBe(1)
    expect(tag).not.toContain('<' + '!--')
  })
})

// ─── useIsActive — edge cases ────────────────────────────────────────────────

describe('useIsActive — edge cases', () => {
  beforeEach(() => {
    setActiveRouter(null)
  })

  test('throws when no router installed', () => {
    expect(() => useIsActive('/')).toThrow('[Pyreon] No router installed')
  })

  test('exact match for root path', () => {
    const router = createRouter({ routes: [{ path: '/', component: Home }], url: '/' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/', true)
    expect(isActive()).toBe(true)
  })

  test('partial match: /admin matches /admin/users', () => {
    const routes: RouteRecord[] = [
      {
        path: '/admin',
        component: Home,
        children: [{ path: 'users', component: About }],
      },
    ]
    const router = createRouter({ routes, url: '/admin/users' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/admin')
    expect(isActive()).toBe(true)
  })

  test('partial match: /admin does NOT match /admin-panel', async () => {
    const routes: RouteRecord[] = [
      { path: '/admin', component: Home },
      { path: '/admin-panel', component: About },
    ]
    const router = createRouter({ routes, url: '/admin-panel' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/admin')
    expect(isActive()).toBe(false)
  })

  test('exact match: /admin does NOT match /admin/users', () => {
    const routes: RouteRecord[] = [
      {
        path: '/admin',
        component: Home,
        children: [{ path: 'users', component: About }],
      },
    ]
    const router = createRouter({ routes, url: '/admin/users' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/admin', true)
    expect(isActive()).toBe(false)
  })

  test('root path partial match only matches /', () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      { path: '/about', component: About },
    ]
    const router = createRouter({ routes, url: '/about' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/')
    // Root path in partial mode should only match "/"
    expect(isActive()).toBe(false)
  })

  test('param pattern: /user/:id matches /user/42 in exact mode', () => {
    const routes: RouteRecord[] = [{ path: '/user/:id', component: User }]
    const router = createRouter({ routes, url: '/user/42' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/user/:id', true)
    expect(isActive()).toBe(true)
  })

  test('param pattern: /user/:id matches /user/42 in partial mode', () => {
    const routes: RouteRecord[] = [
      {
        path: '/user/:id',
        component: User,
        children: [{ path: 'posts', component: About }],
      },
    ]
    const router = createRouter({ routes, url: '/user/42/posts' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/user/:id')
    expect(isActive()).toBe(true)
  })

  test('exact match with wrong segment count returns false', () => {
    const routes: RouteRecord[] = [{ path: '/a/b/c', component: Home }]
    const router = createRouter({ routes, url: '/a/b/c' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/a/b', true)
    expect(isActive()).toBe(false)
  })

  test('partial match with more pattern segments than current returns false', () => {
    const routes: RouteRecord[] = [{ path: '/a', component: Home }]
    const router = createRouter({ routes, url: '/a' })
    setActiveRouter(router as RouterInstance)
    const isActive = useIsActive('/a/b/c')
    expect(isActive()).toBe(false)
  })
})

// ─── useSearchParams — edge cases ────────────────────────────────────────────

describe('useSearchParams — edge cases', () => {
  beforeEach(() => {
    setActiveRouter(null)
  })

  test('throws when no router installed', () => {
    expect(() => useSearchParams()).toThrow('[Pyreon] No router installed')
  })

  test('returns query params from current route', () => {
    const routes: RouteRecord[] = [{ path: '/search', component: Home }]
    const router = createRouter({ routes, url: '/search?q=hello&page=1' })
    setActiveRouter(router as RouterInstance)
    const [get] = useSearchParams()
    expect(get().q).toBe('hello')
    expect(get().page).toBe('1')
  })

  test('merges defaults with route query', () => {
    const routes: RouteRecord[] = [{ path: '/search', component: Home }]
    const router = createRouter({ routes, url: '/search?q=hello' })
    setActiveRouter(router as RouterInstance)
    const [get] = useSearchParams({ q: '', page: '1', sort: 'name' })
    expect(get().q).toBe('hello') // from URL, overrides default
    expect(get().page).toBe('1') // from default
    expect(get().sort).toBe('name') // from default
  })

  test('set navigates with merged query', async () => {
    const routes: RouteRecord[] = [{ path: '/search', component: Home }]
    const router = createRouter({ routes, url: '/search?q=hello' })
    setActiveRouter(router as RouterInstance)
    const [, set] = useSearchParams({ q: '', page: '1' })

    await set({ page: '2' })
    // Router should navigate — check that the route updated
    const route = router.currentRoute()
    expect(route.query.page).toBe('2')
    expect(route.query.q).toBe('hello')
  })
})

// ─── Router — trailing slash normalization ───────────────────────────────────

describe('router — trailing slash normalization', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Home },
    { path: '/about', component: About },
  ]

  test('strip mode (default) removes trailing slashes', () => {
    const router = createRouter({ routes, url: '/about/' })
    expect(router.currentRoute().path).toBe('/about')
  })

  test('add mode ensures trailing slashes', () => {
    const router = createRouter({ routes, url: '/about', trailingSlash: 'add' })
    expect(router.currentRoute().path).toBe('/about/')
  })

  test('ignore mode does not modify path', () => {
    const router = createRouter({ routes, url: '/about/', trailingSlash: 'ignore' })
    expect(router.currentRoute().path).toBe('/about/')
  })

  test('root path is not modified by strip mode', () => {
    const router = createRouter({ routes, url: '/', trailingSlash: 'strip' })
    expect(router.currentRoute().path).toBe('/')
  })

  test('strip mode handles path with query string', async () => {
    const router = createRouter({ routes, url: '/' })
    await router.push('/about/?q=1')
    expect(router.currentRoute().path).toBe('/about')
    expect(router.currentRoute().query.q).toBe('1')
  })
})

// ─── Router — onError handler ────────────────────────────────────────────────

describe('router — onError handler', () => {
  test('onError receives error from failed loader', async () => {
    const errors: unknown[] = []
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/fail',
        component: About,
        loader: async () => {
          throw new Error('loader-error')
        },
      },
    ]
    const router = createRouter({
      routes,
      url: '/',
      onError: (err) => {
        errors.push(err)
        return undefined
      },
    })

    await router.push('/fail')
    expect(errors.length).toBe(1)
    expect((errors[0] as Error).message).toBe('loader-error')
    expect(router.currentRoute().path).toBe('/fail')
  })

  test('onError returning false cancels navigation', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/fail',
        component: About,
        loader: async () => {
          throw new Error('fail')
        },
      },
    ]
    const router = createRouter({
      routes,
      url: '/',
      onError: () => false,
    })

    await router.push('/fail')
    expect(router.currentRoute().path).toBe('/')
  })
})

// ─── Router — destroy ────────────────────────────────────────────────────────

describe('router — destroy', () => {
  test('destroy clears guards, hooks, caches, and blockers', () => {
    const routes: RouteRecord[] = [{ path: '/', component: Home }]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    router.beforeEach(() => true)
    router.afterEach(() => {})
    router._blockers.add(() => false)
    router._loaderData.set(routes[0] as RouteRecord, 'data')

    router.destroy()

    expect(router._blockers.size).toBe(0)
    expect(router._loaderData.size).toBe(0)
    expect(router._abortController).toBeNull()
  })

  test('destroy is idempotent (safe to call twice)', () => {
    const routes: RouteRecord[] = [{ path: '/', component: Home }]
    const router = createRouter({ routes, url: '/' })
    expect(() => {
      router.destroy()
      router.destroy()
    }).not.toThrow()
  })
})

// ─── Router — isReady ────────────────────────────────────────────────────────

describe('router — isReady', () => {
  test('isReady resolves after initial navigation', async () => {
    const routes: RouteRecord[] = [{ path: '/', component: Home }]
    const router = createRouter({ routes, url: '/' })
    await router.isReady()
    // Should not hang
    expect(router.currentRoute().path).toBe('/')
  })
})

// ─── Router — relative path navigation ───────────────────────────────────────

describe('router — relative path navigation', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Home },
    { path: '/user/:id', component: User },
    {
      path: '/admin',
      component: Home,
      children: [
        { path: 'users', component: About },
        { path: 'settings', component: User },
      ],
    },
  ]

  test('relative path ./sibling navigates correctly', async () => {
    const router = createRouter({ routes, url: '/admin/users' })
    await router.push('./settings')
    expect(router.currentRoute().path).toBe('/admin/settings')
  })

  test('relative path ../up navigates correctly', async () => {
    const router = createRouter({ routes, url: '/admin/users' })
    await router.push('../')
    expect(router.currentRoute().path).toBe('/')
  })

  test('absolute path is not modified', async () => {
    const router = createRouter({ routes, url: '/admin/users' })
    await router.push('/user/42')
    expect(router.currentRoute().path).toBe('/user/42')
  })
})

// ─── Router — replace with named route ───────────────────────────────────────

describe('router — replace with named route', () => {
  test('replace with named route navigates correctly', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Home, name: 'home' },
      { path: '/user/:id', component: User, name: 'user' },
    ]
    const router = createRouter({ routes, url: '/' })
    await router.replace({ name: 'user', params: { id: '42' } })
    expect(router.currentRoute().path).toBe('/user/42')
  })

  test('replace with unknown named route falls back to /', async () => {
    const routes: RouteRecord[] = [{ path: '/', component: Home }]
    const router = createRouter({ routes, url: '/' })
    await router.replace({ name: 'nonexistent' })
    expect(router.currentRoute().path).toBe('/')
  })
})

// ─── Router — sanitize unsafe URLs ───────────────────────────────────────────

describe('router — URL sanitization', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Home },
    { path: '/about', component: About },
  ]

  test('blocks vbscript: URI', async () => {
    const router = createRouter({ routes, url: '/' })
    await router.push('vbscript:alert(1)')
    expect(router.currentRoute().path).toBe('/')
  })

  test('blocks absolute URLs (http)', async () => {
    const router = createRouter({ routes, url: '/' })
    await router.push('http://evil.com')
    expect(router.currentRoute().path).toBe('/')
  })

  test('blocks absolute URLs (https)', async () => {
    const router = createRouter({ routes, url: '/' })
    await router.push('https://evil.com')
    expect(router.currentRoute().path).toBe('/')
  })

  test('blocks protocol-relative URLs', async () => {
    const router = createRouter({ routes, url: '/' })
    await router.push('//evil.com')
    expect(router.currentRoute().path).toBe('/')
  })
})

// ─── Router — staleWhileRevalidate ───────────────────────────────────────────

describe('router — staleWhileRevalidate', () => {
  test('serves stale data immediately, revalidates in background', async () => {
    let loaderCallCount = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/data',
        component: About,
        staleWhileRevalidate: true,
        loader: async () => {
          loaderCallCount++
          const v = loaderCallCount
          // The revalidation call (2nd) takes REAL async time so the
          // stale window is deterministic, not microtask-races. The
          // first (blocking) call resolves immediately.
          if (v >= 2) await new Promise<void>((r) => setTimeout(r, 40))
          return `data-v${v}`
        },
      },
    ]
    const swrRecord = routes[1] as RouteRecord
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    // First navigation — loader runs as blocking
    await router.push('/data')
    expect(loaderCallCount).toBe(1)
    expect(router._loaderData.get(swrRecord)).toBe('data-v1')

    // Navigate AWAY, then BACK. The away nav must NOT prune the SWR
    // route's loader data (that was the bug — see the regression note
    // below); on return the SWR fast-path must serve the STALE value
    // immediately and revalidate in the BACKGROUND.
    await router.push('/')
    await router.push('/data')

    // SWR discriminator (load-bearing): the return navigation resolves
    // WITHOUT blocking on the (40ms) loader — the served data is still
    // STALE `data-v1`, revalidation pending. Pre-fix this navigation
    // went through the BLOCKING path (the prune wiped the entry), so
    // `await push('/data')` would have awaited the loader and the data
    // here would already be `data-v2`.
    expect(router._loaderData.get(swrRecord)).toBe('data-v1')

    // Background revalidation then completes and swaps in fresh data.
    await new Promise<void>((r) => setTimeout(r, 80))
    expect(loaderCallCount).toBe(2)
    expect(router._loaderData.get(swrRecord)).toBe('data-v2')
  })

  test('a failing background revalidation surfaces via onError without cancelling or clobbering', async () => {
    // This path only became testable after #617 made the SWR branch
    // actually run (the prune previously made `revalidateSwrLoaders`
    // dead code — the reason an earlier attempt at this fix shipped
    // WITHOUT a test and was reverted). With SWR live, an empty `.catch`
    // is the silent-failure anti-pattern: a persistently-failing
    // revalidation gives the developer zero signal. Contract: the error
    // is surfaced via `onError` exactly once; the (already-settled)
    // navigation is NOT cancelled; the failed revalidation does NOT
    // clobber the stale data (it stays valid + on screen).
    let loaderCallCount = 0
    const onError = vi.fn<(err: unknown, route: unknown) => undefined | false>(() => undefined)
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/data',
        component: About,
        staleWhileRevalidate: true,
        loader: async () => {
          loaderCallCount++
          const v = loaderCallCount
          if (v >= 2) {
            // Real async delay so the rejection is genuinely a
            // background failure (deterministic, not a microtask race).
            await new Promise<void>((r) => setTimeout(r, 40))
            throw new Error('revalidation upstream 503')
          }
          return `data-v${v}`
        },
      },
    ]
    const swrRecord = routes[1] as RouteRecord
    const router = createRouter({ routes, url: '/', onError }) as RouterInstance

    await router.push('/data') // blocking — primes stale data-v1
    expect(router._loaderData.get(swrRecord)).toBe('data-v1')

    await router.push('/') // nav away (SWR data survives — #617)
    await router.push('/data') // SWR: stale served, revalidate in bg

    // Returned on STALE data without blocking; revalidation not failed yet.
    expect(router.currentRoute().path).toBe('/data')
    expect(router._loaderData.get(swrRecord)).toBe('data-v1')
    expect(onError).not.toHaveBeenCalled()

    await new Promise<void>((r) => setTimeout(r, 90)) // revalidation rejects

    expect(loaderCallCount).toBe(2)
    // The previously-empty `.catch` swallowed this entirely. Contract:
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error)
    expect((onError.mock.calls[0]?.[0] as Error)?.message).toBe('revalidation upstream 503')
    // Navigation was NOT cancelled, and the stale value was NOT clobbered
    // by the failed revalidation — it stays valid and on screen.
    expect(router.currentRoute().path).toBe('/data')
    expect(router._loaderData.get(swrRecord)).toBe('data-v1')
  })

  // REGRESSION NOTE (fixed in this PR). `staleWhileRevalidate` was
  // effectively a no-op for the realistic nav-away/back case:
  // `commitNavigation`'s `doCommit` pruned `_loaderData` for every
  // record not in the NEW matched chain on every navigation, so
  // navigating away deleted the SWR route's data and `runLoaders`'
  // `r.staleWhileRevalidate && _loaderData.has(r)` gate was always false
  // on return — `revalidateSwrLoaders` never ran; every visit went
  // through the blocking path. (NB: the earlier hypothesis that
  // `resolveRoute` returns fresh `RouteRecord` objects was WRONG —
  // identity is stable; the prune was the sole cause, proven by an
  // instrumented probe showing SWR fires correctly for `/data → /data`
  // with no nav-away but not for `/data → / → /data`.) Fix: the prune
  // skips `staleWhileRevalidate` records so their data survives
  // navigating away. The strengthened test above is the regression
  // guard — its stale-window assertion fails on the pre-fix prune.
})

describe('preloadRoute / router.preloadComponents', () => {
  test('runs loaders for the preloaded path', async () => {
    let calls = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/u/:id',
        component: User,
        loader: async ({ params }) => {
          calls++
          return { id: params.id, name: `User ${params.id}` }
        },
      },
    ]
    const router = createRouter({ routes, url: '/u/7' }) as RouterInstance

    await preloadRoute(router, '/u/7')

    expect(calls).toBe(1)
    expect(router._loaderData.get(routes[1] as RouteRecord)).toEqual({
      id: '7',
      name: 'User 7',
    })
    // preload prepares data, doesn't navigate
    expect(router.currentRoute().path).toBe('/u/7')
  })

  test('loads lazy components into the cache so render is synchronous', async () => {
    let lazyLoadCalls = 0
    const Lazy = () => null
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/lazy',
        component: lazy(async () => {
          lazyLoadCalls++
          return Lazy
        }),
      },
    ]
    const router = createRouter({ routes, url: '/lazy' }) as RouterInstance

    await preloadRoute(router, '/lazy')

    expect(lazyLoadCalls).toBe(1)
    expect(router._componentCache.get(routes[1] as RouteRecord)).toBe(Lazy)
  })

  // ─── preloadComponents: components only (404 build path, link prefetch) ──
  //
  // The SSG plugin's `__renderNotFound` opts out of loader execution
  // when generating a static 404 page — parent-layout loaders that hit
  // auth resources / external APIs shouldn't fire when there's no real
  // request context to drive them. `preloadComponents` never runs loaders
  // and keeps the lazy-component resolution intact (so the synthetic chain
  // still renders cleanly).
  test('preloadComponents never runs loaders', async () => {
    let calls = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/u/:id',
        component: User,
        loader: async ({ params }) => {
          calls++
          return { id: params.id }
        },
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    await router.preloadComponents('/u/7')

    expect(calls).toBe(0)
    expect(router._loaderData.get(routes[1] as RouteRecord)).toBeUndefined()
  })

  test('preloadRoute runs loaders on every call', async () => {
    let calls = 0
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/u/:id',
        component: User,
        loader: async () => {
          calls++
          return null
        },
      },
    ]
    const router = createRouter({ routes, url: '/u/7' }) as RouterInstance

    await preloadRoute(router, '/u/7')
    expect(calls).toBe(1)

    await preloadRoute(router, '/u/7')
    expect(calls).toBe(2)
  })

  test('preloadComponents loads lazy components (preserves render readiness)', async () => {
    // The 404 build path needs the synthetic-chain components resolved
    // so the render pass doesn't fall back to loadingComponent. Only
    // the data-fetching `r.loader()` calls are skipped.
    let lazyLoadCalls = 0
    let loaderCalls = 0
    const Lazy = () => null
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/lazy',
        component: lazy(async () => {
          lazyLoadCalls++
          return Lazy
        }),
        loader: async () => {
          loaderCalls++
          return null
        },
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    await router.preloadComponents('/lazy')

    // Lazy component IS resolved (needed for render readiness).
    expect(lazyLoadCalls).toBe(1)
    expect(router._componentCache.get(routes[1] as RouteRecord)).toBe(Lazy)
    // Loader was NOT called.
    expect(loaderCalls).toBe(0)
  })

  test('preloadComponents preserves currentRoute (non-navigational)', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Home },
      {
        path: '/u/:id',
        component: User,
        loader: async () => null,
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    await router.preloadComponents('/u/7')

    expect(router.currentRoute().path).toBe('/')
  })
})

// ─── _loaderCache LRU cap (regression for missing _maxCacheSize wiring) ────
describe('router — _loaderCache LRU cap', () => {
  /** The cached keys as the app sees them, through `invalidateLoader`. */
  function appKeys(router: RouterInstance): string[] {
    const keys: string[] = []
    router.invalidateLoader((key) => {
      keys.push(key)

      return false
    })

    return keys
  }

  // Pre-fix: `_maxCacheSize` was wired through from `RouterOptions.maxCacheSize`
  // (default 100) but the loader cache write paths in router.ts never read it
  // — only `_componentCache` enforced the cap. Long-running SPAs navigating
  // dynamic-param routes (`/posts/:id` with hundreds of unique IDs) would
  // accumulate `_loaderCache` entries until manual `invalidateLoader()`.
  // Post-fix: the helper `loaderCacheSet` evicts oldest (insertion-order FIFO)
  // when over the cap, mirroring `_componentCache`.
  test('caps _loaderCache at maxCacheSize, evicts oldest first', async () => {
    const Page = () => null
    const routes: RouteRecord[] = [
      {
        path: '/posts/:id',
        component: Page,
        loader: async ({ params }) => `post-${params.id}`,
        loaderKey: ({ params }) => `posts:${params.id}`,
      },
    ]
    const router = createRouter({ routes, maxCacheSize: 3, url: '/' }) as RouterInstance

    // Drive the loader through 4 distinct keys
    await router.push('/posts/1')
    await router.push('/posts/2')
    await router.push('/posts/3')
    await router.push('/posts/4')

    // Cache must be capped at 3 (not 4).
    expect(router._loaderCache.size).toBe(3)

    // FIFO: the OLDEST insertion (posts:1) must have been evicted.
    expect(appKeys(router).includes('posts:1')).toBe(false)
    expect(appKeys(router).includes('posts:2')).toBe(true)
    expect(appKeys(router).includes('posts:3')).toBe(true)
    expect(appKeys(router).includes('posts:4')).toBe(true)
  })

  test('does not evict when cap is not exceeded', async () => {
    const Page = () => null
    const routes: RouteRecord[] = [
      {
        path: '/posts/:id',
        component: Page,
        loader: async ({ params }) => `post-${params.id}`,
        loaderKey: ({ params }) => `posts:${params.id}`,
      },
    ]
    const router = createRouter({ routes, maxCacheSize: 100, url: '/' }) as RouterInstance

    await router.push('/posts/1')
    await router.push('/posts/2')
    await router.push('/posts/3')

    expect(router._loaderCache.size).toBe(3)
    expect(appKeys(router).includes('posts:1')).toBe(true)
    expect(appKeys(router).includes('posts:2')).toBe(true)
    expect(appKeys(router).includes('posts:3')).toBe(true)
  })

  test('default maxCacheSize (100) caps cache after 100 unique keys', async () => {
    const Page = () => null
    const routes: RouteRecord[] = [
      {
        path: '/posts/:id',
        component: Page,
        loader: async ({ params }) => `post-${params.id}`,
        loaderKey: ({ params }) => `posts:${params.id}`,
      },
    ]
    // No explicit maxCacheSize — uses default 100
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    for (let i = 0; i < 105; i++) {
      await router.push(`/posts/${i}`)
    }

    expect(router._loaderCache.size).toBe(100)
    // Earliest 5 keys (0-4) evicted.
    expect(appKeys(router).includes('posts:0')).toBe(false)
    expect(appKeys(router).includes('posts:4')).toBe(false)
    expect(appKeys(router).includes('posts:5')).toBe(true)
    expect(appKeys(router).includes('posts:104')).toBe(true)
  })
})

// ─── Regression: dedup must not return aborted in-flight promise ───────────
//
// Pre-fix: `router.push` aborts `_abortController` BEFORE starting the next
// nav. If two pushes to the same path happen back-to-back, the in-flight
// Map still holds nav-1's promise (its `.catch` hasn't run yet). The dedup
// returned that promise to nav-2 — but its bound signal is already aborted,
// so nav-2's data path is broken even though it has its own fresh signal.
//
// Post-fix: `_loaderInflight` stores `{ promise, signal }`. Dedup is gated
// on `!signal.aborted`. Aborted entries fall through to a fresh execute
// using nav-2's signal.
describe('router — _loaderInflight aborted-signal dedup', () => {
  test('back-to-back navigation re-executes loader with fresh signal when previous was aborted', async () => {
    let invocations = 0
    let resolveLoader1: ((data: unknown) => void) | null = null

    const Page = () => null
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/data',
        component: Page,
        loader: async ({ signal }) => {
          invocations++
          const myInvocation = invocations
          // Wire signal-abort → reject so the nav actually fails on abort.
          // The first invocation hangs until manually resolved; later
          // invocations resolve immediately.
          if (myInvocation === 1) {
            return new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => reject(new Error('aborted')))
              resolveLoader1 = _resolve
            })
          }
          return `data-${myInvocation}`
        },
      },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance

    // Nav 1 → /data. Loader invocation #1 starts, hangs.
    const nav1 = router.push('/data').catch(() => {})
    await new Promise<void>((r) => queueMicrotask(() => r()))

    // Nav 2 → /data. router.push aborts ac1 first, then calls executeLoader.
    // Pre-fix: dedup returns nav-1's promise (whose signal is now aborted).
    // Post-fix: dedup skipped (signal.aborted=true), fresh loader runs.
    const nav2 = router.push('/data')

    // Resolve nav-1's hung promise (won't actually deliver — already aborted)
    const r1 = resolveLoader1 as ((d: unknown) => void) | null
    if (r1) r1('data-1')

    await nav2
    await nav1

    // Post-fix: 2 invocations (nav-1 aborted, nav-2 ran fresh).
    // Pre-fix: 1 invocation (nav-2 deduped to nav-1's aborted promise).
    expect(invocations).toBe(2)
    expect(router.currentRoute().path).toBe('/data')
  })
})

describe('router.preload — resolves lazy components for SSR (0.30.0 empty-page regression)', () => {
  // The synchronous SSR render needs every matched route component ALREADY
  // resolved — an unresolved `lazy()` falls back to its empty loading state,
  // so the page renders blank inside the layout (status 200, template shell).
  // `router.preload` resolves lazy COMPONENTS into the cache (and runs
  // loaders); the SSR handler calls it before render. `prefetchLoaderData`
  // (loaders-only, the RouterLink-prefetch path) does NOT — the handler used
  // to call THAT, which is why `mode: 'ssr'`/`'isr'` shipped empty pages while
  // SSG (already on `preload`) rendered. These lock the `preload` contract the
  // handler now depends on. Bisect: drop the component-resolution loop in
  // `router.preload` → `_componentCache.get(rec)` is undefined → these fail.

  test('populates _componentCache for a lazy leaf component', async () => {
    const LazyPage = () => null
    const routes: RouteRecord[] = [
      { path: '/', component: lazy(() => Promise.resolve({ default: LazyPage })) },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    await preloadRoute(router, '/')
    const rec = router.currentRoute().matched[0]
    expect(rec).toBeDefined()
    expect(router._componentCache.get(rec!)).toBe(LazyPage)
  })

  test('resolves a lazy PAGE nested under an eager layout (the zero fs-router shape)', async () => {
    const Layout = () => null
    const LazyAbout = () => null
    const routes: RouteRecord[] = [
      {
        // Eager layout (always rendered) wrapping a lazy page — the exact
        // shape that shipped the layout but a BLANK page pre-fix.
        path: '/',
        component: Layout,
        children: [
          { path: 'about', component: lazy(() => Promise.resolve({ default: LazyAbout })) },
        ],
      },
    ]
    const router = createRouter({ routes, url: '/about' }) as RouterInstance
    await preloadRoute(router, '/about')
    const [layoutRec, pageRec] = router.currentRoute().matched
    expect(layoutRec).toBeDefined()
    expect(pageRec).toBeDefined()
    expect(router._componentCache.get(layoutRec!)).toBe(Layout)
    expect(router._componentCache.get(pageRec!)).toBe(LazyAbout)
  })
})
