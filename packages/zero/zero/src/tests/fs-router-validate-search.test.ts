/**
 * `export const validateSearch` in a route file reaches the route record
 * (#5085). zero advertised it as a per-route export, but fs-router never
 * collected it, so `useValidatedSearch()` was always `{}` in a file-routed app.
 *
 * A lazy page's validator stays in the page's own chunk: the record carries
 * `lazyValidateSearch(() => import(<page>).then((m) => m.validateSearch))`,
 * which the router resolves in the async part of a navigation and in
 * `preloadComponents` (SSR, SSG and the hydrating client) before anything
 * reads the validated search. The full page module is what runs, so a
 * validator that depends on the module's top-level code (or an import's side
 * effects) computes exactly what it computes everywhere else. Eager records
 * (static mode, the non-literal-meta fallback, layouts) reference the module
 * they already import.
 *
 * Real path: route files on disk → `scanRouteFiles` → `generateRouteModule`
 * (what `virtual:zero/routes` serves) → the generated module is written to
 * disk and imported → `createRouter` → the matched route's `search` (what
 * `useValidatedSearch()` returns). The no-route-code-in-the-entry check of a
 * real build is `integration/loader-route-split.test.ts`.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RouteRecord } from '@pyreon/router'
import { createRouter } from '@pyreon/router'
import { afterAll, describe, expect, it } from 'vitest'
import { detectRouteExports, generateRouteModule, scanRouteFiles } from '../fs-router'
import manifest from '../manifest'

const FIXTURE = join(__dirname, 'fixture-validate-search')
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

describe('validateSearch is a collected route export', () => {
  it('the manifest advertises it (premise)', () => {
    expect(JSON.stringify(manifest)).toContain('`validateSearch`')
  })

  it('detectRouteExports reports it, in each export form', () => {
    for (const src of [
      'export const validateSearch = (r) => r\nexport default () => null',
      'export function validateSearch(r) { return r }\nexport default () => null',
      'const v = (r) => r\nexport { v as validateSearch }\nexport default () => null',
      "export { validateSearch } from './schema'\nexport default () => null",
    ]) {
      expect(detectRouteExports(src, 'a.tsx').hasValidateSearch, src).toBe(true)
    }
    expect(detectRouteExports('export type validateSearch = 1\nexport default () => null', 'a.ts').hasValidateSearch).toBe(
      false,
    )
  })

  for (const mode of ['ssr', 'ssg'] as const) {
    it.each([
      ['/search?page=2', { page: 2 }, 'validateSearch only (lazy page)'],
      ['/filtered?page=2', { page: 2 }, 'validateSearch + loader (mixed branch)'],
      ['/shop?sort=desc', { sort: 'desc' }, "a _layout's validateSearch applies to its pages"],
    ])(`${mode}: %s → route.search is the validated object once the route is resolved (%s)`, async (url, expected) => {
      const router = createRouter({ routes: await generatedRoutes(mode), url })
      // What every SSR/SSG host and the hydrating client do before rendering.
      await router.preloadComponents(url)
      expect(router.currentRoute().search).toEqual(expected)
    })
  }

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
    expect(code).toContain(`lazyValidateSearch(() => import("${search}").then((m) => m.validateSearch))`)
    expect(code).not.toMatch(new RegExp(`^import [^\\n]* from "${search}"`, 'm'))
    expect(code).toContain('import { lazy, lazyValidateSearch } from "@pyreon/router"')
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

describe('validateSearch only inside the default export', () => {
  it('is reported by the route scan with the named export to write', () => {
    const exp = detectRouteExports(
      "import { definePage } from 'kit'\nexport default definePage({ validateSearch: (r) => r, component: () => null })",
      'a.tsx',
    )
    expect(exp.hasValidateSearch).toBe(false)
    expect(exp.validateSearchInDefault).toBe(true)
  })
})
