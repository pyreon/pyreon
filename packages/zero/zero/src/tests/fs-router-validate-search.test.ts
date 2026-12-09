/**
 * `export const validateSearch` in a route file reaches the route record
 * (#5085). zero advertised it as a per-route export, but fs-router never
 * collected it, so `useValidatedSearch()` was always `{}` in a file-routed app.
 *
 * The router calls `validateSearch` while MATCHING, before a lazy page chunk
 * can load, so the generated routes module imports it statically — through a
 * split module (`<route>?zero-route-export=validateSearch`, see
 * `route-export-split.ts`) that holds only the validator and what it
 * references. The page keeps its own chunk; the real-build check of that is
 * `integration/loader-route-split.test.ts`.
 *
 * Real path: route files on disk → `scanRouteFiles` → `generateRouteModule`
 * (what `virtual:zero/routes` serves) → the generated module is written to
 * disk and imported → `createRouter` resolves a URL with a query → the matched
 * route's `search` (what `useValidatedSearch()` returns). Vitest has no zero
 * plugin, so the split import loads the whole route file here; the split
 * module itself is evaluated separately below.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRouter } from '@pyreon/router'
import { afterAll, describe, expect, it } from 'vitest'
import { detectRouteExports, generateRouteModule, scanRouteFiles } from '../fs-router'
import manifest from '../manifest'
import { parseRouteExportId, routeExportModule } from '../route-export-split'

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
    ])(`${mode}: %s → route.search is the validated object (%s)`, async (url, expected) => {
      const files = await scanRouteFiles(ROUTES_DIR)
      const code = generateRouteModule(files, ROUTES_DIR, mode === 'ssg' ? { staticImports: true } : {})
      const { routes } = (await importGenerated(`routes-${mode}`, code)) as { routes: never[] }
      const router = createRouter({ routes, url })
      expect(router.currentRoute().search).toEqual(expected)
    })
  }

  it('lazy pages import it through the split module, never the page module statically', async () => {
    const files = await scanRouteFiles(ROUTES_DIR)
    const code = generateRouteModule(files, ROUTES_DIR)
    const search = `${ROUTES_DIR}/search.tsx`
    expect(code).toContain(`from "${search}?zero-route-export=validateSearch"`)
    expect(code).not.toMatch(new RegExp(`import \\* as \\w+ from "${search}"`))
    expect(code).toContain(`lazy(() => import("${search}")`)
  })
})

const PAGE = `
export const loader = async () => ({ rows: [] })
export const meta = { title: 'Page' }
export default function Page() { return null }
`

/**
 * Executable route modules (TypeScript, no JSX) from review rounds 1-3. Each
 * mutates or configures what its validator reads in a different way; the split
 * copy must validate exactly like the full module for every query below.
 */
const BEHAVIOUR_CASES: Record<string, string> = {
  pluginCall: `import { z } from './stubs/zlite'
import { extend } from './stubs/zlite-extend'
extend(z)
const sort = z.sort(['asc', 'desc'])
export const validateSearch = (raw: Record<string, string>) => ({ sort: sort(raw.sort), extended: z.extended })`,
  mutatedConfig: `const allowed = ['asc']
if ((globalThis as Record<string, unknown>).__never__) allowed.push('desc')
allowed.push('relevance')
export const validateSearch = (raw: Record<string, string>) => ({ sort: allowed.includes(raw.sort ?? '') ? raw.sort : 'asc' })`,
  valueNamespace: `namespace Sorts { export const allowed = ['asc', 'desc'] }
export const validateSearch = (raw: Record<string, string>) => ({ sort: Sorts.allowed.includes(raw.sort ?? '') ? raw.sort : 'asc' })`,
  enumMember: `enum Sort { Asc = 'asc', Desc = 'desc' }
export const validateSearch = (raw: Record<string, string>) => ({ sort: raw.sort === Sort.Desc ? Sort.Desc : Sort.Asc })`,
  declarationCallsMutator: `const allowed = ['asc']
function addDesc() { allowed.push('desc') }
const ready = addDesc()
export const validateSearch = (raw: Record<string, string>) => ({ sort: allowed.includes(raw.sort ?? '') ? raw.sort : 'asc' })`,
  classStaticBlock: `const allowed = ['asc']
function addDesc() { allowed.push('desc') }
class Boot { static { addDesc() } }
export const validateSearch = (raw: Record<string, string>) => ({ sort: allowed.includes(raw.sort ?? '') ? raw.sort : 'asc' })`,
  destructuringAssignment: `let sort = 'asc', dir = 'down'
;({ sort, dir } = { sort: 'desc', dir: 'up' })
export const validateSearch = (raw: Record<string, string>) => ({ sort: raw.sort ?? sort, dir })`,
  objectAssign: `const defaults = { sort: 'asc' }
Object.assign(defaults, { sort: 'desc' })
export const validateSearch = (raw: Record<string, string>) => ({ ...defaults, ...raw })`,
  increment: `let max = 1
max++
export const validateSearch = (raw: Record<string, string>) => ({ page: Math.min(Number(raw.page ?? '1'), max) })`,
  keptFromDropped: `const base = ['asc']
const allowed = [...base, 'desc']
base.push('x')
export const validateSearch = () => ({ allowed, base })`,
  circular: `const a: { b: unknown } = { b: null }
const b = { a }
a.b = b
export const validateSearch = () => ({ linked: (a.b as { a: unknown }).a === a })`,
  globalMutation: `;(globalThis as Record<string, unknown>).__SPLIT_ALLOWED = ['a', 'b']
export const validateSearch = (raw: Record<string, string>) => ({ ok: ((globalThis as Record<string, unknown>).__SPLIT_ALLOWED as string[]).includes(raw.sort ?? '') })`,
  shadowedParam: `import { heavySort } from './stubs/heavy'
function sort(rows: string[]) { return heavySort(rows) }
export const validateSearch = ({ sort, page }: Record<string, string>) => ({ sort: sort ?? 'asc', page: Number(page ?? '1') })`,
  importThenExport: `import { validateSearch } from './stubs/params'
import { HEAVY_MARKER } from './stubs/heavy'
const unused = HEAVY_MARKER
export { validateSearch }`,
}

const QUERIES: Array<Record<string, string>> = [{}, { sort: 'desc' }, { sort: 'relevance', page: '3' }, { sort: 'b', dir: 'x' }]

describe('routeExportModule — the split copy validates exactly like the full module', () => {
  for (const [name, body] of Object.entries(BEHAVIOUR_CASES)) {
    it(name, async () => {
      const source = `${body}\n${PAGE}`
      const full = (await importGenerated(`full-${name}`, source)).validateSearch as (r: Record<string, string>) => unknown
      const cut = routeExportModule(source, `${FIXTURE}/${name}.ts`, 'validateSearch')
      const split = (await importGenerated(`split-${name}`, cut)).validateSearch as (r: Record<string, string>) => unknown
      for (const q of QUERIES) expect(split({ ...q }), JSON.stringify(q)).toEqual(full({ ...q }))
      // Never the page's own exports.
      expect(cut).not.toMatch(/function Page|loader|title: 'Page'/)
    })
  }
})

describe('routeExportModule — what the split copy contains', () => {
  const split = (src: string, warn?: (m: string) => void) =>
    routeExportModule(src, '/r/page.tsx', 'validateSearch', warn ? { warn } : {})

  it('a re-export is the whole module (zero-cost fast path; the page is not read)', () => {
    expect(split(`import './side-effect'\ninitAnalytics()\nexport { validateSearch } from './search-params'\n${PAGE}`)).toBe(
      "export { validateSearch } from './search-params'\n",
    )
    expect(split(`export { mySearch as validateSearch } from './s'\n${PAGE}`)).toBe(
      "export { mySearch as validateSearch } from './s'\n",
    )
  })

  it('references are scope-aware: a parameter, a local, a property key or a JSX attribute name keeps nothing', () => {
    const out = split(`import { HeavyChart } from 'heavy-chart'
import { heavySort } from 'heavy-lib'
function sort(rows) { return heavySort(rows) }
function page() { return <HeavyChart/> }
const view = <HeavyChart/>
const cfg = { limit: 5 }
export function validateSearch({ sort, page }) {
  const view = page ?? 'grid'
  return { sort, view, max: cfg.limit, el: <x page={page} sort={sort} /> }
}
export default page`)
    expect(out).not.toMatch(/heavy-chart|heavy-lib|function sort|function page|const view = <HeavyChart/)
    expect(out).toContain('const cfg')
  })

  it('asset imports are removed; a side-effect import of code is kept (it runs in both copies)', () => {
    const out = split(`import './page.css'
import './page.module.scss'
import './logo.svg?url'
import './raw.txt?raw'
import 'zod-openapi/extend'
export const validateSearch = (raw) => raw`)
    expect(out).toBe("import 'zod-openapi/extend'\nconst validateSearch = (raw) => raw\nexport { validateSearch }\n")
  })

  it('types are erased; an `import x = require()` and a decorated class are kept', () => {
    const out = split(`import type { Search } from './types'
import { type Other, z } from 'zod'
import fs = require('fs')
function reg(c) { allowed.push('d') }
const allowed = ['a']
@reg class X {}
export const validateSearch = (raw): Search => z.any().parse({ raw, allowed })`)
    expect(out).not.toContain('./types')
    expect(out).toContain("import { z } from 'zod'")
    expect(out).not.toContain('Other')
    expect(out).toContain("import fs = require('fs')")
    expect(out).toContain('@reg class X {}')
    expect(out).toContain('function reg')
  })

  it('a kept top-level await is a build warning naming it', () => {
    const warnings: string[] = []
    const out = split(`const cfg = await fetch('/cfg').then((r) => r.json())
export const validateSearch = (raw) => ({ ...cfg, ...raw })`, (m) => warnings.push(m))
    expect(out).toContain('await fetch')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/top-level await.*entry waits/)
  })

  it('a page export that runs code touching what the validator keeps is a build error, not a silent drop', () => {
    expect(() =>
      split(`const allowed = ['a']
export const validateSearch = () => allowed
export default (allowed.push('b'), function Page() { return null })`),
    ).toThrow(/\[Pyreon\] \/r\/page\.tsx: .*page export .*`allowed`.*own module/s)
    expect(() =>
      split(`import { definePage } from 'heavy-page-kit'
export const validateSearch = (raw) => ({ page: Number(raw.page ?? 1) })
export default definePage({ validateSearch })`),
    ).toThrow(/`validateSearch`.*re-export it from the\s+route/s)
  })

  it('a validateSearch that is not a named export cannot be split (a [Pyreon] error)', () => {
    expect(() => split(`export * from './search-params'\n${PAGE}`)).toThrow(/\[Pyreon\] \/r\/page\.tsx: .*validateSearch/)
  })

  it('parseRouteExportId accepts only the allow-listed exports', () => {
    expect(parseRouteExportId('/r/a.tsx?zero-route-export=validateSearch')).toEqual({
      file: '/r/a.tsx',
      name: 'validateSearch',
    })
    expect(parseRouteExportId('/r/a.tsx?zero-route-export=default')).toBeNull()
    expect(parseRouteExportId('/r/a.tsx')).toBeNull()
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
