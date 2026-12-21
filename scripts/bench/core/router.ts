/**
 * Route matching benchmark — resolveRoute() vs popular routers at 10/50/200
 * route tables, brought up to the repo's fundamentals-bench objectivity
 * standard (per-cell process isolation, pooled CI95, tie markers).
 *
 * Routers compared (REAL installed deps — no shims):
 *   - @pyreon/router   — compiled segments + static map + first-segment dispatch
 *   - find-my-way      — radix tree (Fastify)
 *   - hono             — SmartRouter (RegExpRouter mega-regex + Trie fallback)
 *   - radix3           — radix tree (unjs / Nitro / H3 / Nuxt)
 *   - react-router     — the data router's matcher (branches flattened and ranked once)
 *   - @tanstack/router — router.getMatchedRoutes (processed route tree, TanStack Router)
 *   - vue-router       — router.resolve (Vue Router v4+)
 *   - path-to-regexp   — pre-compiled linear scan (Next.js pages-router shape)
 *
 * OBJECTIVITY CONTRACT (mirrors packages/fundamentals/validate/bench):
 *   1. `NODE_ENV=production` forced before imports — several routers gate
 *      dev-only warnings/instrumentation on it. Every arm runs from the
 *      bench's PRODUCTION BUNDLE (`ensureFolded` → scripts/bench/folded.ts),
 *      so Pyreon's dev gates are constants as in a shipped app rather than a
 *      per-call env read only the source-imported Pyreon arm would pay.
 *   2. INPUT ROTATION: every timed loop cycles through 8 path VARIANTS of the
 *      scenario shape (different ids / files / misses). A constant input lets
 *      JSC/V8 hoist loop-invariant work and hands an unfair win to whichever
 *      library the JIT happens to specialize — rotation forces every library
 *      to do real per-call work. (Bench lesson from the 2026-07 loop.)
 *   3. CORRECTNESS GATE before timing: for every size × scenario × variant,
 *      every router must match the EXPECTED route (verified by route
 *      identity, not just "non-null") and extract the expected param value.
 *      A router that "wins" by matching the wrong route or skipping param
 *      extraction is caught here.
 *   4. PER-CELL PROCESS ISOLATION: each (size|scenario|lib) cell runs in
 *      fresh `bun` child processes so one library's IC/JIT pollution can't
 *      skew another's numbers; PROCS=5 independent processes per cell.
 *   5. Median of pooled samples + seeded CLUSTER-bootstrap 95% CI over processes; a competitor
 *      whose CI overlaps the winner's is marked 🤝 tied.
 *   6. No forced GC — Bun.gc(true) causes JSC jettison→re-tier bimodality
 *      (fake losses). Warmup amortizes compile/JIT (Hono's SmartRouter picks
 *      + builds its RegExpRouter on first match; TanStack/Vue precompute).
 *   7. Machine stamp printed with results.
 *
 *   8. SINK: every arm's timed result has one field read into a numeric
 *      sink (`Adapter.field`: chain length or route-id length), checked
 *      non-zero by the gate and printed per lib.
 *   9. TWO MISS ROWS: "first-char miss" (`/zzz-…`, a first character no route
 *      has: the best case for Pyreon's first-character index) and "miss under
 *      a known prefix" (`/user/:id/x/y`, a real route plus extra segments).
 *      The per-size "average" line covers the MATCHING rows only; the miss
 *      rows and a geometric mean over all rows are printed beside it, so no
 *      headline average hinges on a miss row.
 *  10. React Router is timed through the data router's matcher (branches
 *      flattened and ranked once, `V6RegExMatcher`), not bare `matchRoutes`,
 *      which re-flattens the table on every call.
 *
 * HONEST LIMITS (author-judge): written + judged by the Pyreon authors. All
 * routers are exercised through their public match/resolve APIs, but they do
 * different amounts of WORK per call — Pyreon's resolveRoute returns a full
 * ResolvedRoute (params + parsed query + merged meta + matched chain),
 * find-my-way/radix3 return a handler + params, Vue resolve builds a full
 * location object. Hono's `router.match` returns raw captures only, so its
 * timed arm also builds the params object from them (see buildHono); before
 * 2026-11 that construction ran only in the untimed gate. The comparison is "cost of the library's canonical
 * match entry point", not a claim of identical per-call work.
 *
 * Usage:
 *   bun scripts/bench/core/router.ts            # full protocol run (~6-9 min)
 *   bun scripts/bench/core/router.ts --quick    # 1 process/cell, fewer runs
 *   bun scripts/bench/core/router.ts --cell K   # internal worker mode
 */

// SELF-RE-EXEC so NODE_ENV=production is in the ENVIRONMENT before any module
// evaluates.
//
// A top-level `process.env.NODE_ENV = 'production'` does NOT work here: ESM
// hoists static imports above every statement, so the assignment runs after
// the libraries have already loaded. That was previously documented as safe on
// the grounds that every library here reads NODE_ENV at CALL time — but
// `vue-router` does not: its shipped code references `process.env.NODE_ENV` in
// 11 files and it ships development/production export conditions, so it was
// being benchmarked in its DEV build. That biases the comparison in our
// favour, which is the one direction that must never be left standing.
//
// The re-exec is the only form that beats hoisting; value imports below are
// DYNAMIC so they evaluate only in the prod-env child.
// Declared HERE, above its first use in the re-exec guard below — the guard
// must run before any value import, so the ambient has to precede it. `stdio`
// is part of the type because the guard inherits the child's streams; the
// previous declaration only covered `{ env }`, which the orchestrator's later
// call happened not to need.
import { ensureFolded } from '../ensure-folded'

declare const Bun: {
  spawnSync: (
    cmd: string[],
    opts: {
      env: Record<string, string | undefined>
      stdio?: ('inherit' | 'pipe' | 'ignore')[]
    },
  ) => { stdout: Uint8Array; stderr: Uint8Array; exitCode: number }
  version: string
}

// Run from the production bundle (NODE_ENV folded, as an app bundler does), not from source. From source every
// Pyreon dev gate on the match path reads `process.env.NODE_ENV` per call, which the pre-built rivals do not pay.
// See ensure-folded.ts. Inside the bundle the guard below is folded away; it remains for PYREON_BENCH_UNFOLDED=1.
ensureFolded(import.meta.path)

if (process.env.NODE_ENV !== 'production') {
  const child = Bun.spawnSync(['bun', import.meta.path, ...process.argv.slice(2)], {
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  process.exit(child.exitCode ?? 0)
}

import type { RouteRecord } from '../../../packages/core/router/src/types'

const {
  createRootRoute,
  createRoute,
  createMemoryHistory: createTanStackHistory,
  createRouter: createTanStackRouter,
} = await import('@tanstack/react-router')
const FindMyWay = (await import('find-my-way')).default
const { Hono } = await import('hono')
const { match: ptrMatch } = await import('next/dist/compiled/path-to-regexp')
const { createRouter: createRadix3 } = await import('radix3')
// React Router's data routers (createBrowserRouter, createMemoryRouter) flatten and rank the route table once and
// match against the result. The public `matchRoutes(routes, path)` repeats that work on every call, which no app
// on a data router pays. The data router's matcher class is not a public export, so it is loaded by path.
const { V6RegExMatcher } = (await import(
  new URL('./lib/router/matcher.js', import.meta.resolve('react-router').replace('/development/', '/production/')).href
)) as {
  V6RegExMatcher: new (basename: string) => {
    update: (routes: unknown[]) => void
    match: (path: string) => Array<{ route: { rid?: string }; params: Record<string, unknown> }> | null
  }
}
const { createMemoryHistory, createRouter: createVueRouter } = await import('vue-router')
const { resolveRoute } = await import('../../../packages/core/router/src/match')
const { clusterBootstrapCI95, medianOf } = await import('../../../examples/benchmark/cluster-bootstrap')

// ─── Route tables (shared across all routers) ─────────────────────────────────

const Noop = () => null
const VueNoop = { template: '<div/>' }

interface RouteDef {
  /** Route id — used for identity-verified correctness (route.name / handler tag) */
  rid: string
  /** Pattern for Pyreon (`:param`, `:splat*`, `(.*)`) */
  pattern: string
  /** Flat pattern for find-my-way / hono (`:param`, trailing `*`) */
  flat: string
}

function generateTable(count: number): { pyreonRoutes: RouteRecord[]; flatDefs: RouteDef[] } {
  const pyreonRoutes: RouteRecord[] = []
  const flatDefs: RouteDef[] = []
  const addFlat = (rid: string, pattern: string, flat = pattern) =>
    flatDefs.push({ rid, pattern, flat })

  pyreonRoutes.push({ path: '/', name: 'root', component: Noop })
  addFlat('root', '/')
  for (const p of ['/about', '/pricing', '/contact', '/terms']) {
    pyreonRoutes.push({ path: p, name: p.slice(1), component: Noop })
    addFlat(p.slice(1), p)
  }

  pyreonRoutes.push({ path: '/user/:id', name: 'user', component: Noop })
  addFlat('user', '/user/:id')
  pyreonRoutes.push({ path: '/post/:id/comment/:commentId', name: 'comment', component: Noop })
  addFlat('comment', '/post/:id/comment/:commentId')

  // Nested (Pyreon nests; flattened for the others)
  pyreonRoutes.push({
    path: '/admin',
    name: 'admin',
    component: Noop,
    children: [
      { path: 'dashboard', name: 'admin-dashboard', component: Noop },
      {
        path: 'users',
        name: 'admin-users',
        component: Noop,
        children: [{ path: ':id/settings', name: 'admin-user-settings', component: Noop }],
      },
    ],
  })
  addFlat('admin-dashboard', '/admin/dashboard')
  addFlat('admin-user-settings', '/admin/users/:id/settings')

  // Splat
  pyreonRoutes.push({ path: '/files/:path*', name: 'files', component: Noop })
  flatDefs.push({ rid: 'files', pattern: '/files/:path*', flat: '/files/*' })

  // Pad to size with the same static/dynamic/nested mix the app-shaped table uses
  let i = pyreonRoutes.length
  while (i < count) {
    if (i % 3 === 0) {
      const p = `/page-${i}`
      pyreonRoutes.push({ path: p, name: `page-${i}`, component: Noop })
      addFlat(`page-${i}`, p)
    } else if (i % 3 === 1) {
      const p = `/entity-${i}/:id`
      pyreonRoutes.push({ path: p, name: `entity-${i}`, component: Noop })
      addFlat(`entity-${i}`, p)
    } else {
      pyreonRoutes.push({
        path: `/group-${i}`,
        name: `group-${i}`,
        component: Noop,
        children: [
          { path: 'list', name: `group-${i}-list`, component: Noop },
          { path: ':id', name: `group-${i}-item`, component: Noop },
        ],
      })
      addFlat(`group-${i}-list`, `/group-${i}/list`)
      addFlat(`group-${i}-item`, `/group-${i}/:id`)
    }
    i++
  }

  // Wildcard fallback (all routers get an equivalent catch-all)
  pyreonRoutes.push({ path: '(.*)', name: 'catchall', component: Noop })

  return { pyreonRoutes, flatDefs }
}

// ─── Scenarios: 8 rotated variants each, with expected route id + param ──────

interface Variant {
  path: string
  /** Expected matched route id (identity gate) */
  rid: string
  /** Expected param VALUE that must appear in the extracted params (if any) */
  param?: string
}

interface Scenario {
  name: string
  variants: Variant[]
}

function scenarios(count: number): Scenario[] {
  const statics: Variant[] = [
    { path: '/', rid: 'root' },
    { path: '/about', rid: 'about' },
    { path: '/pricing', rid: 'pricing' },
    { path: '/contact', rid: 'contact' },
    { path: '/terms', rid: 'terms' },
    { path: '/about', rid: 'about' },
    { path: '/pricing', rid: 'pricing' },
    { path: '/terms', rid: 'terms' },
  ]
  // At larger sizes, rotate late-table statics in (positional bias check)
  if (count >= 50) {
    const late: Variant[] = []
    for (let i = count - 1; i >= 10 && late.length < 3; i--) {
      if (i % 3 === 0) late.push({ path: `/page-${i}`, rid: `page-${i}` })
    }
    statics.splice(5, late.length, ...late)
  }

  const ids = ['1', '42', '999', '7', '123456', 'abc', 'x-1', '0']
  return [
    { name: 'static', variants: statics },
    {
      name: 'dynamic (1 param)',
      variants: ids.map((id) => ({ path: `/user/${id}`, rid: 'user', param: id })),
    },
    {
      // 8 rotating paths let a router that caches results per path answer from the cache. 4,096 ids do not.
      name: 'dynamic, 4,096 ids',
      variants: Array.from({ length: 4096 }, (_, i) => ({ path: `/user/${i * 7919}`, rid: 'user', param: String(i * 7919) })),
    },
    {
      name: 'dynamic (2 params)',
      variants: ids.map((id, i) => ({
        path: `/post/${id}/comment/c${i}`,
        rid: 'comment',
        param: id,
      })),
    },
    {
      name: 'nested static (2 deep)',
      variants: Array.from({ length: 8 }, () => ({
        path: '/admin/dashboard',
        rid: 'admin-dashboard',
      })),
    },
    {
      name: 'nested dynamic (3 deep)',
      variants: ids.map((id) => ({
        path: `/admin/users/${id}/settings`,
        rid: 'admin-user-settings',
        param: id,
      })),
    },
    {
      name: 'splat',
      variants: ids.map((id, i) => ({
        path: `/files/docs/${2020 + i}/report-${id}.pdf`,
        rid: 'files',
      })),
    },
    {
      // The FIRST-CHARACTER MISS: no route starts with `z`, so a first-segment / first-character index (Pyreon's
      // `firstCharMask`) rejects it at once. Kept, labelled, as the best case for such an index.
      name: 'miss → catch-all (first-char miss)',
      variants: ids.map((id) => ({ path: `/zzz-${id}/nope`, rid: 'catchall' })),
    },
    {
      // The row above starts with a segment no route has, which a first-segment index rejects at once. Real misses
      // are more often a wrong tail under a known prefix, so both are measured.
      name: 'miss under a known prefix',
      variants: ids.map((id) => ({ path: `/user/${id}/x/y`, rid: 'catchall' })),
    },
  ]
}

// ─── Router adapters: build once, match(path) + verify(path, variant) ────────

type Lib =
  | 'Pyreon'
  | 'find-my-way'
  | 'Hono'
  | 'radix3'
  | 'React Router'
  | 'TanStack'
  | 'Vue Router'
  | 'Next.js*'

const LIBS: Lib[] = [
  'Pyreon',
  'find-my-way',
  'Hono',
  'radix3',
  'React Router',
  'TanStack',
  'Vue Router',
  'Next.js*',
]

interface Adapter {
  match: (path: string) => unknown
  /**
   * Reads one field of a `match` result into a number for the sink (the matched chain length, the route id's
   * length, …). Every arm's result is consumed this way, so no match can be dropped as unused.
   */
  field: (result: any) => number
  /** Return the matched route id + extracted params for the correctness gate */
  inspect: (path: string) => { rid: string | null; params: Record<string, unknown> }
}

function toTanStackPath(flat: string): string {
  if (flat.endsWith('/*')) return flat.replace('/*', '/$')
  return flat.replace(/:(\w+)\*/g, '$').replace(/:(\w+)/g, (_m, name) => `$${name}`)
}

/**
 * Build ONE lib's adapter. Lazy per-lib on purpose: each worker process
 * benchmarks a single (size|scenario|lib) cell — building all 8 routers'
 * 200-route tables per spawn multiplied worker setup time ~8× for nothing
 * (and warming OTHER libs' code in the same process would erode the very
 * isolation the per-cell spawn buys).
 */
function buildAdapter(count: number, lib: Lib): Adapter {
  return buildersByLib[lib](generateTable(count))
}

type Table = { pyreonRoutes: RouteRecord[]; flatDefs: RouteDef[] }

const buildersByLib: Record<Lib, (t: Table) => Adapter> = {
  Pyreon: buildPyreon,
  'find-my-way': buildFindMyWay,
  Hono: buildHono,
  radix3: buildRadix3,
  'React Router': buildReactRouter,
  TanStack: buildTanStack,
  'Vue Router': buildVue,
  'Next.js*': buildNextJs,
}

function buildPyreon({ pyreonRoutes }: Table): Adapter {
  // Pyreon
  return {
    match: (p) => resolveRoute(p, pyreonRoutes),
    field: (r) => r.matched.length,
    inspect: (p) => {
      const r = resolveRoute(p, pyreonRoutes)
      const leaf = r.matched[r.matched.length - 1]
      return { rid: leaf?.name ?? null, params: r.params }
    },
  }
}

function buildFindMyWay({ flatDefs }: Table): Adapter {
  // find-my-way — tag each handler with its rid
  const fmw = FindMyWay()
  for (const d of flatDefs) {
    const handler = () => null
    ;(handler as unknown as { rid: string }).rid = d.rid
    fmw.on('GET', d.flat, handler)
  }
  {
    const handler = () => null
    ;(handler as unknown as { rid: string }).rid = 'catchall'
    fmw.on('GET', '/*', handler)
  }
  return {
    match: (p) => fmw.find('GET', p),
    field: (r) => (r === null ? 0 : (r.handler as { rid: string }).rid.length),
    inspect: (p) => {
      const res = fmw.find('GET', p)
      return {
        rid: res ? ((res.handler as unknown as { rid?: string }).rid ?? null) : null,
        params: (res?.params ?? {}) as Record<string, unknown>,
      }
    },
  }
}

function buildHono({ flatDefs }: Table): Adapter {
  // Hono — SmartRouter; handlers tagged with rid
  const app = new Hono()
  for (const d of flatDefs) {
    const handler = Object.assign((c: { text: (s: string) => unknown }) => c.text(''), {
      rid: d.rid,
    })
    app.get(d.flat, handler as never)
  }
  app.get('/*', Object.assign((c: { text: (s: string) => unknown }) => c.text(''), { rid: 'catchall' }) as never)
  const honoRouter = app.router
  // Hono's `router.match` returns raw captures (a stash array + a name→index
  // ParamIndexMap) and never builds a params object; Hono's Context does that
  // lazily for the app. Every other arm here returns usable params (Pyreon a
  // full ResolvedRoute), so the TIMED call includes the params construction
  // too — the work any caller of `match` needs. The gate (`inspect`) reads
  // the same function, so what is verified is exactly what is timed.
  //
  // hono Result<T> = [[ [ [handler, routeMeta], ParamIndexMap ], ... ], stash?]
  // — RegExpRouter puts param VALUES in the stash (res[1]) with the
  // ParamIndexMap mapping name→stash index; TrieRouter puts the value
  // directly. Multiple entries return in registration order (middleware
  // semantics) — the FIRST is the specific route (catch-all registered last).
  const honoResolve = (p: string): { rid: string | null; params: Record<string, unknown> } => {
    const res = honoRouter.match('GET', p) as [
      Array<[[unknown, unknown], Record<string, number | string>]>,
      (Array<string | null> | undefined)?,
    ]
    const first = res[0][0]
    if (!first) return { rid: null, params: {} }
    const [handlerRecord, paramMap] = first
    const stash = res[1]
    const params: Record<string, unknown> = {}
    for (const k in paramMap) {
      const v = paramMap[k]
      params[k] = stash && typeof v === 'number' ? stash[v] : v
    }
    return { rid: (handlerRecord[0] as { rid?: string }).rid ?? null, params }
  }
  return {
    match: honoResolve,
    field: (r) => (r.rid === null ? 0 : r.rid.length),
    inspect: honoResolve,
  }
}

function buildRadix3({ flatDefs }: Table): Adapter {
  const radix = createRadix3()
  for (const d of flatDefs) {
    const path = d.flat.endsWith('/*') ? `${d.flat.slice(0, -1)}**` : d.flat
    radix.insert(path, { rid: d.rid })
  }
  radix.insert('/**', { rid: 'catchall' })
  return {
    match: (p) => radix.lookup(p),
    field: (r) => (r === null ? 0 : r.rid.length),
    inspect: (p) => {
      const res = radix.lookup(p) as { rid?: string; params?: Record<string, unknown> } | null
      return { rid: res?.rid ?? null, params: res?.params ?? {} }
    },
  }
}

function buildReactRouter({ flatDefs }: Table): Adapter {
  // React Router uses `/*` natively for splat routes, which is exactly the
  // flat token (`/files/*`) — so no transform is needed (unlike radix3 `/**`,
  // TanStack `/$`, solid `/:splat(.*)*`). Pass `d.flat` through directly.
  const rrRoutes = flatDefs.map((d) => ({
    path: d.flat,
    element: null,
    rid: d.rid,
  }))
  rrRoutes.push({ path: '*', element: null, rid: 'catchall' })
  const matcher = new V6RegExMatcher('/')
  matcher.update(rrRoutes)
  return {
    match: (p) => matcher.match(p),
    field: (r) => (r === null ? 0 : r.length),
    inspect: (p) => {
      const res = matcher.match(p)
      const leaf = res?.[res.length - 1]
      return {
        rid: leaf?.route.rid ?? null,
        params: leaf?.params ?? {},
      }
    },
  }
}

function buildTanStack({ flatDefs }: Table): Adapter {
  const rootRoute = createRootRoute()
  const tsIdToRid = new Map<string, string>()
  const childRoutes = flatDefs.map((d) => {
    const tsPath = toTanStackPath(d.flat)
    tsIdToRid.set(`/${tsPath.replace(/^\//, '')}`, d.rid)
    return createRoute({ getParentRoute: () => rootRoute, path: tsPath })
  })
  // Root splat catch-all — every other router gets one; the OLD harness
  // omitted TanStack's, so its "wildcard" rows timed a cheap MISS instead
  // of a catch-all match (caught by the identity-verified gate).
  childRoutes.push(createRoute({ getParentRoute: () => rootRoute, path: '$' }))
  const routeTree = rootRoute.addChildren(childRoutes)
  const tanstackRouter = createTanStackRouter({
    routeTree,
    history: createTanStackHistory({ initialEntries: ['/'] }),
  })
  return {
    // `getMatchedRoutes` is the matcher alone. `matchRoutes` also builds match objects (search validation, loader
    // deps, context), which is navigation work no other arm does. It keeps a cache per path, so the rows that rotate
    // 8 paths time that cache; the 4,096-id row is the one that runs the tree match.
    match: (p) => tanstackRouter.getMatchedRoutes(p),
    field: (r) => r[0].length,
    inspect: (p) => {
      const [matchedRoutes, rawParams] = tanstackRouter.getMatchedRoutes(p)
      const leaf = matchedRoutes[matchedRoutes.length - 1] as { id: string } | undefined
      if (!leaf) return { rid: null, params: {} }
      // The id is the TanStack path form; map back to rid (catch-all = '/$')
      const rid = tsIdToRid.get(leaf.id) ?? (leaf.id === '/$' ? 'catchall' : null)
      return { rid, params: rawParams as Record<string, unknown> }
    },
  }
}

function buildVue({ flatDefs }: Table): Adapter {
  const vueRoutes = flatDefs.map((d) => ({
    path: d.flat.endsWith('/*')
      ? d.flat.replace('/*', '/:splat(.*)*')
      : d.flat,
    component: VueNoop,
    meta: { rid: d.rid },
  }))
  vueRoutes.push({ path: '/:pathMatch(.*)*', component: VueNoop, meta: { rid: 'catchall' } })
  const vueRouter = createVueRouter({ history: createMemoryHistory(), routes: vueRoutes })
  return {
    match: (p) => vueRouter.resolve(p),
    field: (r) => r.matched.length,
    inspect: (p) => {
      const res = vueRouter.resolve(p)
      const leaf = res.matched[res.matched.length - 1]
      return {
        rid: (leaf?.meta as { rid?: string } | undefined)?.rid ?? null,
        params: res.params as Record<string, unknown>,
      }
    },
  }
}

function buildNextJs({ flatDefs }: Table): Adapter {
  // path-to-regexp linear scan (Next.js pages-router shape)
  const toPtr = (flat: string) => (flat.endsWith('/*') ? `${flat.slice(0, -2)}/(.*)` : flat)
  const matchers = flatDefs.map((d) => ({ rid: d.rid, match: ptrMatch(toPtr(d.flat)) }))
  matchers.push({ rid: 'catchall', match: ptrMatch('/(.*)') })
  const ptrScan = (p: string): { rid: string; params: Record<string, unknown> } | false => {
    for (const m of matchers) {
      const result = m.match(p)
      if (result) return { rid: m.rid, params: result.params as Record<string, unknown> }
    }
    return false
  }
  return {
    match: (p) => ptrScan(p),
    field: (r) => (r === false ? 0 : r.rid.length),
    inspect: (p) => {
      const res = ptrScan(p)
      return res === false ? { rid: null, params: {} } : res
    },
  }
}

// ─── Timing core (worker) ─────────────────────────────────────────────────────

const now = () => Number(process.hrtime.bigint())

/**
 * Time-budgeted sampling: warm up for ~`warmupMs`, calibrate the per-run
 * iteration count to ~`runMs` of work, then take `runs` timed windows.
 * Fixed iteration counts are unusable across libraries whose per-op cost
 * spans 6ns → 450µs (a 20k-iter window is 0.1ms for one lib and 9s for
 * another); time-budgeted windows give every library the same number of
 * samples with comparable window lengths.
 */
function measureSamples(
  fn: () => void,
  { warmupMs = 300, runMs = 25, runs = 12 } = {},
): number[] {
  // Warmup — amortize JIT/compile (Hono builds its matchers on first match).
  let warmIters = 0
  const warmEnd = now() + warmupMs * 1e6
  while (now() < warmEnd) {
    for (let i = 0; i < 64; i++) fn()
    warmIters += 64
  }
  // Calibrate iterations per timed window (~runMs each, min 256 iters).
  const calibT0 = now()
  for (let i = 0; i < 256; i++) fn()
  const perOp = (now() - calibT0) / 256
  const iters = Math.max(256, Math.round((runMs * 1e6) / perOp))
  void warmIters
  const samples: number[] = []
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) fn()
    const t1 = now()
    samples.push((t1 - t0) / iters) // ns/op
  }
  return samples
}

// ─── Worker mode: run ONE (size|scenario|lib) cell ────────────────────────────

const SIZES = [10, 50, 200]

/** Every timed result has one field read into this sink (`Adapter.field`), so no match can be dropped as unused. */
let sink = 0

const cellArg = process.argv.indexOf('--cell')
if (cellArg !== -1) {
  const key = process.argv[cellArg + 1]!
  const [sizeStr, scenarioName, lib] = key.split('|') as [string, string, Lib]
  const size = Number(sizeStr)
  const adapter = buildAdapter(size, lib)
  const sc = scenarios(size).find((x) => x.name === scenarioName)
  if (!sc) throw new Error(`unknown scenario ${scenarioName}`)
  const matchFn = adapter.match
  const field = adapter.field
  const paths = sc.variants.map((v) => v.path)
  const mask = paths.length - 1 // both sizes used (8 and 4,096) are powers of two
  let i = 0
  // Rotate the variants through the timed loop (see OBJECTIVITY CONTRACT #2)
  const fn = () => {
    sink = (sink + field(matchFn(paths[i]!))) | 0
    i = (i + 1) & mask
  }
  const quick = process.argv.includes('--quick')
  const samples = measureSamples(fn, quick ? { warmupMs: 150, runMs: 10, runs: 8 } : {})
  process.stdout.write(JSON.stringify({ samples, sink }))
  process.exit(0)
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

const QUICK = process.argv.includes('--quick')
const PROCS = QUICK ? 1 : 5

// Correctness gate — identity-verified, all sizes × scenarios × variants × libs
{
  let checked = 0
  for (const size of SIZES) {
    const adapters = Object.fromEntries(
      LIBS.map((l) => [l, buildAdapter(size, l)]),
    ) as Record<Lib, Adapter>
    for (const sc of scenarios(size)) {
      for (const v of sc.variants) {
        for (const lib of LIBS) {
          const { rid, params } = adapters[lib].inspect(v.path)
          if (rid !== v.rid) {
            throw new Error(
              `[correctness] size=${size} ${sc.name} ${lib}: "${v.path}" matched "${rid}" — expected "${v.rid}"`,
            )
          }
          if (v.param !== undefined) {
            const values = Object.values(params).map((x) => String(x))
            if (!values.includes(v.param)) {
              throw new Error(
                `[correctness] size=${size} ${sc.name} ${lib}: "${v.path}" params ${JSON.stringify(params)} missing expected value "${v.param}"`,
              )
            }
          }
          // The field the timed loop sinks must be readable from the TIMED call's result, and non-zero: every path
          // here matches a route (misses match the catch-all).
          const f = adapters[lib].field(adapters[lib].match(v.path))
          if (!Number.isFinite(f) || f <= 0) {
            throw new Error(`[correctness] size=${size} ${sc.name} ${lib}: sink field of "${v.path}" read ${f}`)
          }
          checked++
        }
      }
    }
  }
  console.log(`✓ correctness gate passed — ${checked} (size × scenario × variant × lib) cells agree\n`)
  // `BENCH_GATE_ONLY=1`: stop after the gate (a smoke check on a busy machine; no timing).
  if (process.env.BENCH_GATE_ONLY === '1') process.exit(0)
}

interface CellResult {
  median: number
  lo: number
  hi: number
}

const fmtNs = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(2)}µs` : `${n.toFixed(0)}ns`)
const opsPerSec = (ns: number) => Math.round(1e9 / ns)
const fmtOps = (n: number) => n.toLocaleString('en-US')

console.log('Router Matching Benchmark (protocol run)')
console.log(
  `Bun ${Bun.version} · ${process.platform}/${process.arch} · NODE_ENV=production · ` +
    `${PROCS} process(es) per cell, interleaved across libs · median ns/op ± cluster-bootstrap CI95 over processes · 🤝 = CI overlaps winner`,
)
console.log('* Next.js uses path-to-regexp internally (pre-compiled, linear scan)')
console.log('AUTHOR-JUDGE CAVEAT: written + judged by the Pyreon authors — see file header.\n')

const allJson: unknown[] = []
const sinks = Object.fromEntries(LIBS.map((l) => [l, 0])) as Record<Lib, number>

for (const size of SIZES) {
  const scs = scenarios(size)
  const rows: Array<{ scenario: string; cells: Record<Lib, CellResult> }> = []

  for (const [scIndex, sc] of scs.entries()) {
    const cells = {} as Record<Lib, CellResult>
    const clustersByLib = Object.fromEntries(LIBS.map((l) => [l, [] as number[][]])) as Record<Lib, number[][]>
    // Process p of every lib, then p + 1 (a load burst spreads over the row), lib order rotated per process and row.
    for (let p = 0; p < PROCS; p++) {
      const k = (p + scIndex) % LIBS.length
      for (const lib of [...LIBS.slice(k), ...LIBS.slice(0, k)]) {
        const key = `${size}|${sc.name}|${lib}`
        const proc = Bun.spawnSync(
          ['bun', import.meta.path, '--cell', key, ...(QUICK ? ['--quick'] : [])],
          { env: { ...process.env, NODE_ENV: 'production' } },
        )
        if (proc.exitCode !== 0) {
          throw new Error(
            `cell worker failed: ${key}\n${new TextDecoder().decode(proc.stderr)}`,
          )
        }
        const out = JSON.parse(new TextDecoder().decode(proc.stdout)) as { samples: number[]; sink: number }
        if (typeof out.sink !== 'number') throw new Error(`cell worker returned no sink: ${key}`)
        sinks[lib] += out.sink
        clustersByLib[lib].push(out.samples)
      }
    }
    for (const lib of LIBS) {
      const clusters = clustersByLib[lib]
      // Samples from one process share its JIT tiering, so the processes are the independent draws.
      const [lo, hi] = clusterBootstrapCI95(clusters, { resamples: 1500 })
      cells[lib] = { median: medianOf(clusters.flat()), lo, hi }
    }
    rows.push({ scenario: sc.name, cells })
    console.error(`  measured ${size} routes × ${sc.name}`)
  }

  // ── Per-size table ──
  console.log(`Route table: ${size} routes`)
  const LABEL_W = 26
  const COL_W = 15
  console.log(`  ${'test (ns/op)'.padEnd(LABEL_W)}${LIBS.map((l) => l.padStart(COL_W)).join('')}`)
  console.log(`  ${'-'.repeat(LABEL_W + COL_W * LIBS.length)}`)

  for (const r of rows) {
    const meds = LIBS.map((l) => r.cells[l].median)
    const min = Math.min(...meds)
    const winner = LIBS[meds.indexOf(min)]!
    const w = r.cells[winner]
    const line = LIBS.map((l) => {
      const c = r.cells[l]
      const tied = l !== winner && c.lo <= w.hi && c.hi >= w.lo
      const mark = l === winner ? '★' : tied ? '🤝' : ''
      return `${mark}${fmtNs(c.median)}`.padStart(COL_W)
    }).join('')
    console.log(`  ${r.scenario.padEnd(LABEL_W)}${line}`)
  }

  // ── Averages (ops/sec of the mean ns — keeps run-all.ts extractor contract:
  // "average" line, first number = Pyreon ops/sec) ──
  // The "average" line covers the MATCHING rows only. A mean of ns/op is dominated by the slowest rows, and for the
  // linear-scan arms those are the misses; the first-character miss is also Pyreon's index best case. Both miss rows
  // are averaged separately, and a geometric mean of per-row times (no single row dominates it) is printed too.
  const isMiss = (name: string) => name.startsWith('miss')
  const hitRows = rows.filter((r) => !isMiss(r.scenario))
  const missRows = rows.filter((r) => isMiss(r.scenario))
  const meanNs = (rs: typeof rows) => LIBS.map((l) => rs.reduce((t, r) => t + r.cells[l].median, 0) / rs.length)
  const avgNs = meanNs(hitRows)
  const avgOps = avgNs.map((ns) => opsPerSec(ns))
  console.log(`  ${'-'.repeat(LABEL_W + COL_W * LIBS.length)}`)
  console.log(
    `  ${'average'.padEnd(LABEL_W)}${avgOps.map((o) => fmtOps(o).padStart(COL_W)).join('')}   (ops/s of the mean ns, matching rows only)`,
  )
  const best = Math.min(...avgNs)
  console.log(
    `  ${'vs best'.padEnd(LABEL_W)}${avgNs.map((ns) => `${(ns / best).toFixed(2)}x`.padStart(COL_W)).join('')}`,
  )
  const missNs = meanNs(missRows)
  const bestMiss = Math.min(...missNs)
  console.log(
    `  ${'miss rows, vs best'.padEnd(LABEL_W)}${missNs.map((ns) => `${(ns / bestMiss).toFixed(2)}x`.padStart(COL_W)).join('')}   (mean of both miss rows)`,
  )
  const geo = LIBS.map((l) => Math.exp(rows.reduce((t, r) => t + Math.log(r.cells[l].median), 0) / rows.length))
  const bestGeo = Math.min(...geo)
  console.log(
    `  ${'geomean all rows, vs best'.padEnd(LABEL_W)}${geo.map((g) => `${(g / bestGeo).toFixed(2)}x`.padStart(COL_W)).join('')}`,
  )

  // Per-size verdict counts (row wins + ties)
  const wins: Record<string, number> = {}
  for (const r of rows) {
    const meds = LIBS.map((l) => r.cells[l].median)
    const min = Math.min(...meds)
    const winner = LIBS[meds.indexOf(min)]!
    const w = r.cells[winner]
    const tiedSet = LIBS.filter((l) => r.cells[l].lo <= w.hi && r.cells[l].hi >= w.lo)
    const label = tiedSet.length > 1 ? `🤝 ${tiedSet.join('=')}` : winner
    wins[label] = (wins[label] ?? 0) + 1
  }
  console.log(
    `  ${'row verdicts'.padEnd(LABEL_W)}${Object.entries(wins)
      .map(([k, v]) => `${k}×${v}`)
      .join(' · ')}`,
  )
  console.log()

  allJson.push({
    size,
    rows: rows.map((r) => ({
      scenario: r.scenario,
      cells: Object.fromEntries(
        LIBS.map((l) => [
          l,
          { ...r.cells[l], opsPerSec: opsPerSec(r.cells[l].median) },
        ]),
      ),
    })),
  })
}

console.log(`sink per lib (one field of every match result read): ${LIBS.map((l) => `${l}=${sinks[l]}`).join(' · ')}\n`)
console.log(
  JSON.stringify({
    meta: {
      bun: Bun.version,
      platform: `${process.platform}/${process.arch}`,
      isolation: `per-cell, ${PROCS} process(es), interleaved across libs, order rotated`,
      ci: 'cluster-bootstrap-95 over processes (seeded)',
      rotation: '8 path variants cycled per timed loop',
    },
    sizes: allJson,
  }),
)
