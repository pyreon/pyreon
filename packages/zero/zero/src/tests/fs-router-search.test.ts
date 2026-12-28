/**
 * `export const search` in a route file reaches the route record (#5085).
 *
 * A lazy page's validator stays in the page's own chunk: the record carries
 * `_lazyExportedSearch(() => import(<page>))`,
 * which the router resolves in the async part of a navigation and in
 * `preloadComponents` (SSR, SSG and the hydrating client) before anything
 * reads the validated search. The full page module is what runs, so a
 * validator that depends on the module's top-level code (or an import's side
 * effects) computes exactly what it computes everywhere else. Eager records
 * (static mode, the non-literal-meta fallback, layouts) take the export of the
 * module they already import: `_exportedSearch(_1)`. Both take only what
 * `defineSearch` made, because many things are called `search`.
 *
 * Real path: route files on disk → `scanRouteFiles` → `generateRouteModule`
 * (what `virtual:zero/routes` serves) → the generated module is written to
 * disk and imported → `createRouter` → the matched route's `search` (what
 * `useSearch()` returns). The no-route-code-in-the-entry check of a
 * real build is `integration/loader-route-split.test.ts`.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RouteRecord } from '@pyreon/router'
import { createRouter } from '@pyreon/router'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { assertRouteFileShapes, detectRouteExports, generateRouteModule, scanRouteFiles } from '../fs-router'
import type { FileRoute } from '../types'
import manifest from '../manifest'

const FIXTURE = join(__dirname, 'fixture-search')
const ROUTES_DIR = join(FIXTURE, 'routes')
const written: string[] = []

afterAll(() => {
  for (const f of written) rmSync(f, { force: true })
})

/** Write `code` next to the fixture (so it resolves workspace packages) and import it. */
async function importGenerated(name: string, code: string): Promise<Record<string, unknown>> {
  const file = join(FIXTURE, `${name}.gen.ts`)
  writeFileSync(file, code)
  written.push(file)

  return import(/* @vite-ignore */ `${file}?t=${written.length}`)
}

async function generatedRoutes(mode: 'ssr' | 'ssg'): Promise<RouteRecord[]> {
  const files = await scanRouteFiles(ROUTES_DIR)
  const code = generateRouteModule(files, ROUTES_DIR, mode === 'ssg' ? { staticImports: true } : {})
  const mod = await importGenerated(`routes-${mode}`, code)

  return mod.routes as RouteRecord[]
}

describe('`search` is a collected route export', () => {
  it('the manifest advertises it (premise)', () => {
    expect(JSON.stringify(manifest)).toContain('`search`')
  })

  it('detectRouteExports reports it, in each export form', () => {
    for (const src of [
      'export const search = (r) => r\nexport default () => null',
      'export function search(r) { return r }\nexport default () => null',
      'const v = (r) => r\nexport { v as search }\nexport default () => null',
      "export { search } from './schema'\nexport default () => null",
    ]) {
      expect(detectRouteExports(src, 'a.tsx').hasSearch, src).toBe(true)
    }
    expect(detectRouteExports('export type search = 1\nexport default () => null', 'a.ts').hasSearch).toBe(
      false,
    )
  })

  for (const mode of ['ssr', 'ssg'] as const) {
    it.each([
      ['/search?page=2', { page: 2 }, 'search only (lazy page)'],
      ['/filtered?page=2', { page: 2 }, 'search + loader (mixed branch)'],
      ['/shop?sort=desc', { sort: 'desc' }, "a _layout's search applies to its pages"],
      ['/late?page=2', { page: 2 }, 'a `lazySearch`, whose schema is another chunk'],
    ])(`${mode}: %s → route.search is the validated object once the route is resolved (%s)`, async (url, expected) => {
      const router = createRouter({ routes: await generatedRoutes(mode), url })
      // What every SSR/SSG host and the hydrating client do before rendering.
      await router.preloadComponents(url)
      expect(router.currentRoute().search).toEqual(expected)
    })
  }

  it.each(['ssr', 'ssg'] as const)('%s: only what `defineSearch` made counts', async (mode) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const router = createRouter({ routes: await generatedRoutes(mode), url: '/' })
    await router.push('/box?q=tea')
    expect(router.currentRoute()).toMatchObject({ path: '/box', query: { q: 'tea' }, search: {} })
    await router.push('/plain?q=tea')
    expect(router.currentRoute().matched).toEqual([])
    const said = warn.mock.calls.map(String)
    expect(said.filter((text) => text.includes('"box.tsx" exports a `search` that is not the search of the route'))).toHaveLength(1)
    expect(said.filter((text) => text.includes('"plain.tsx" exports a plain schema or function as `search`'))).toHaveLength(1)
    warn.mockRestore()
  })

  it('a client navigation resolves it before anything reads the validated search', async () => {
    const router = createRouter({ routes: await generatedRoutes('ssr'), url: '/' })
    const seenByGuard: unknown[] = []
    router.beforeEach((to) => {
      seenByGuard.push(to.search)
      return true
    })
    await router.push('/search?page=7')
    expect(seenByGuard).toEqual([{ page: 7 }])
    expect(router.currentRoute().search).toEqual({ page: 7 })
  })

  it('the generated module imports no route code: a lazy validator is only a dynamic import', async () => {
    const files = await scanRouteFiles(ROUTES_DIR)
    const code = generateRouteModule(files, ROUTES_DIR)
    const search = `${ROUTES_DIR}/search.tsx`
    expect(code).toContain(`search: __lazySearch(() => import("${search}"), process.env.NODE_ENV !== "production" && "search.tsx")`)
    expect(code).not.toMatch(new RegExp(`^import [^\\n]* from "${search}"`, 'm'))
    // A module imported statically hands its export over (a layout, a page whose meta is computed).
    expect(code).toMatch(/search: __exportedSearch\(_\d+, .*"shop\/_layout.tsx"\)/)
    expect(code).toMatch(/search: __exportedSearch\(_m\d+\.search, /)
    expect(code).toContain('import { _exportedSearch as __exportedSearch, _lazyExportedSearch as __lazySearch } from "@pyreon/router/internal"')
  })
})

// Review round 3: validators whose result depends on module-level code. The
// FULL page module is what runs, so the answer is the same on the server
// (SSR / SSG / hydration: `preloadComponents`) and on a client navigation.
describe('a validator that depends on its module’s top-level code behaves the same everywhere', () => {
  it.each([
    ['/side/e1?sort=desc', { sort: 'desc' }, "an import's side effect (plugin.ts pushes 'desc')"],
    ['/side/e2', { v: 'x', f: 'y' }, 'a default parameter reading a module binding'],
    ['/side/e3?sort=desc', { sort: 'desc' }, "a template literal's implicit toString()"],
  ])('%s → %j (%s)', async (url, expected) => {
    const routes = await generatedRoutes('ssr')
    const server = createRouter({ routes, url })
    await server.preloadComponents(url)
    expect(server.currentRoute().search).toEqual(expected)

    const client = createRouter({ routes, url: '/' })
    await client.push(url)
    expect(client.currentRoute().search).toEqual(expected)
  })
})

describe('a check of the address that would not run fails the scan', () => {
  const scan = (source: string) => () =>
    assertRouteFileShapes([
      { filePath: 'orders.tsx', urlPath: '/orders', isLayout: false, exports: detectRouteExports(`${source}\nexport default () => null`, 'orders.tsx') } as FileRoute,
    ])

  it.each(['export const validateSearch = (r) => r', "export { validateSearch } from './schema'"])('the old name of the export: %s', (source) => {
    expect(scan(source)).toThrow('"orders.tsx": the export `validateSearch` is `export const search = defineSearch(…)` now. Write it, or run `pyreon upgrade`.')
  })

  it.each([
    'export const search = (r) => r',
    'export const other = 1, search = (r) => r',
    'export const search = async function (r) { return r }',
    'export function search(r) { return r }',
    'export async function search(r) { return r }',
    'const v = (r) => r\nexport { v as search }',
    'function v(r) { return r }\nexport { v as search }',
    'export const search = ((r: Raw) => r) as Check',
    'export const search = ((r) => r) satisfies Check',
  ])('a function: %s', (source) => {
    expect(scan(source)).toThrow(
      '"orders.tsx": the export `search` is a function, and only `defineSearch` of @pyreon/router makes a check of it. Write `export const search = defineSearch(…)`, or give it another name.',
    )
  })

  it.each([
    'export const search = defineSearch((r) => r)',
    'const check = (r) => r\nexport const search = defineSearch(check)',
    'function check(r) { return r }\nexport const search = defineSearch(check)',
    'export const search = lazySearch(() => import("./schema"))',
    "export const search = signal('')",
    "export { search } from './schema'",
    "import { search } from './schema'\nexport { search }",
    'export const loader = () => { const search = (r) => r; return search }\nexport const search = defineSearch(loader)',
    'const search = (r) => r',
    'export type search = (r: string) => string',
    'export type validateSearch = 1',
  ])('not what the scan cannot tell, or is none: %s', (source) => {
    expect(scan(source)).not.toThrow()
  })
})
