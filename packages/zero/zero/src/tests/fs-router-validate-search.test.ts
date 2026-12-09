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

describe('routeExportModule — the split module', () => {
  const split = (src: string) => routeExportModule(src, '/r/page.tsx', 'validateSearch')

  it('keeps the export, the declarations it references (transitively) and their imports', () => {
    const out = split(`
import { h } from '@pyreon/core'
import Heavy from './heavy-chart'
import { clamp, unused } from './math'
import * as z from 'zod'
import './page.css'
import type { Search } from './types'

const MAX = 100
const limit = (n: number) => clamp(n, 1, MAX)
const schema = z.object({ page: z.number() })
const pageOnly = Heavy

export const validateSearch = (raw: Record<string, string>): Search =>
  schema.parse({ page: limit(Number(raw.page)) })

console.log('page module side effect')

export default function Page() {
  return h(Heavy, { data: pageOnly })
}
`)
    expect(out).toBe(
      [
        "import { clamp } from './math'",
        "import * as z from 'zod'",
        'const MAX = 100',
        'const limit = (n: number) => clamp(n, 1, MAX)',
        'const schema = z.object({ page: z.number() })',
        'const validateSearch = (raw: Record<string, string>): Search =>\n  schema.parse({ page: limit(Number(raw.page)) })',
        'export { validateSearch }',
        '',
      ].join('\n'),
    )
  })

  it('export function, a local alias, and a re-export', () => {
    expect(split('import { a } from "./a"\nexport function validateSearch(r) { return a(r) }\nexport default () => null')).toBe(
      'import { a } from "./a"\nfunction validateSearch(r) { return a(r) }\nexport { validateSearch }\n',
    )
    expect(split('const v = (r) => r\nexport { v as validateSearch }\nexport const other = 1')).toBe(
      'const v = (r) => r\nexport { v as validateSearch }\n',
    )
    expect(split("export { parse as validateSearch } from './schema'\nexport default () => null")).toBe(
      "export { parse as validateSearch } from './schema'\n",
    )
  })

  it('a default import and a namespace import of one module are kept as two valid clauses', () => {
    expect(split("import d, * as ns from './m'\nexport const validateSearch = (r) => ns.f(d(r))")).toBe(
      "import d, * as ns from './m'\nconst validateSearch = (r) => ns.f(d(r))\nexport { validateSearch }\n",
    )
  })

  it('a file whose validateSearch it cannot split is a [Pyreon] error naming the file', () => {
    expect(() => split('export default () => null')).toThrow(/\[Pyreon\] \/r\/page\.tsx: .*validateSearch/)
  })

  it('evaluates: the validator works, and nothing else of the page is exported', async () => {
    const source = `
import { h } from '@pyreon/core'
const toPage = (v: string | undefined) => Number(v ?? '1')
export const validateSearch = (raw: Record<string, string>) => ({ page: toPage(raw.page) })
export const loader = async () => ({ rows: [] })
export default function Search() { return h('p', null, 'x') }
`
    const mod = await importGenerated('split-eval', split(source))
    expect(Object.keys(mod)).toEqual(['validateSearch'])
    expect((mod.validateSearch as (r: Record<string, string>) => unknown)({ page: '7' })).toEqual({ page: 7 })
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
