/**
 * `mode: 'auto'` reads a page together with every `_layout` above it, and the
 * build names prerendered pages that route middleware covers.
 */
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyModeInference,
  collectFileRouteModes,
  invalidateRouteScanCache,
  resolveAutoModeSync,
  scanRouteFilesWithExports,
} from '../fs-router'
import { expandRoutesForLocales } from '../i18n-routing'
import type { RouteRules } from '../route-modes'
import { warnStaticMiddleware } from '../static-middleware-check'
import type { RenderMode } from '../types'

const PAGE = 'export default () => null\n'
const LAYOUT = 'export const layout = () => null\n'
const MIDDLEWARE = 'export const middleware = () => undefined\n'
const GUARD = 'export const guard = () => true\n'
const LOADER = 'export const loader = async () => ({})\n'
const PATHS = "export const getStaticPaths = () => [{ params: { slug: 'a' } }]\n"

let dir: string

/** Write route files into the test's routes directory. */
function routes(files: Record<string, string>): void {
  for (const [file, source] of Object.entries(files)) {
    const full = join(dir, file)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, source)
  }
}

async function modes(appMode: RenderMode | 'auto' = 'auto', rules?: RouteRules): Promise<Record<string, string>> {
  const entries = await collectFileRouteModes(dir, appMode, rules)

  return Object.fromEntries(entries.map((e) => [e.pattern, e.mode]))
}

const pipeline = () => resolveAutoModeSync(dir, undefined, { existsSync, readdirSync, readFileSync, statSync }).mode

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-layout-chain-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe("mode: 'auto' infers from the page and every layout above it", () => {
  it.each([
    ['middleware', MIDDLEWARE],
    ['a guard', GUARD],
    ['a loader', LOADER],
  ])('a layout with %s makes the pages under it ssr, at any depth, and no others', async (_name, source) => {
    routes({
      'index.tsx': PAGE,
      'team/_layout.tsx': LAYOUT + source,
      'team/index.tsx': PAGE,
      'team/docs/_layout.tsx': LAYOUT,
      'team/docs/guide.tsx': PAGE,
      'teams.tsx': PAGE,
    })

    expect(await modes()).toEqual({
      '/': 'ssg',
      '/team': 'ssr',
      '/team/docs/guide': 'ssr',
      '/teams': 'ssg',
    })
    expect(pipeline()).toBe('ssr')
  })

  it('a root layout covers every page; a route group layout covers its own directory', async () => {
    routes({ '_layout.tsx': LAYOUT + MIDDLEWARE, 'index.tsx': PAGE, 'a/b/c.tsx': PAGE })
    expect(await modes()).toEqual({ '/': 'ssr', '/a/b/c': 'ssr' })

    rmSync(dir, { recursive: true })
    routes({ '(app)/_layout.tsx': LAYOUT + MIDDLEWARE, '(app)/home.tsx': PAGE, 'about.tsx': PAGE })
    // The scan is memoized per routes directory.
    invalidateRouteScanCache()
    expect(await modes()).toEqual({ '/home': 'ssr', '/about': 'ssg' })
  })

  it('getStaticPaths keeps a page static next to a loader, not behind middleware or a guard', async () => {
    routes({
      'blog/_layout.tsx': LAYOUT + LOADER,
      'blog/[slug].tsx': PAGE + PATHS,
      'team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'team/[slug].tsx': PAGE + PATHS,
      'staff/_layout.tsx': LAYOUT + GUARD,
      'staff/[slug].tsx': PAGE + PATHS,
      'own/[slug].tsx': PAGE + PATHS + MIDDLEWARE,
    })

    expect(await modes()).toEqual({
      '/blog/:slug': 'ssg',
      '/team/:slug': 'ssr',
      '/staff/:slug': 'ssr',
      '/own/:slug': 'ssr',
    })
  })

  it('declarations still win: revalidate, renderMode on the page or a layout, routeRules', async () => {
    routes({
      '_layout.tsx': LAYOUT + MIDDLEWARE,
      'cached.tsx': PAGE + 'export const revalidate = 60\n',
      'declared.tsx': PAGE + "export const renderMode = 'ssg'\n",
      'docs/_layout.tsx': LAYOUT + "export const renderMode = 'ssg'\n",
      'docs/guide.tsx': PAGE,
      'ruled.tsx': PAGE,
      'free.tsx': PAGE,
    })

    expect(await modes('auto', { '/ruled': { renderMode: 'spa' } })).toEqual({
      '/cached': 'isr',
      '/declared': 'ssg',
      '/docs/guide': 'ssg',
      '/ruled': 'spa',
      '/free': 'ssr',
    })
  })

  it('the generated routes carry the same answer, for every locale', async () => {
    routes({
      '_layout.tsx': LAYOUT,
      'index.tsx': PAGE,
      'team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'team/index.tsx': PAGE,
    })
    const scanned = await scanRouteFilesWithExports(dir, 'ssr')

    for (const strategy of ['prefix', 'prefix-except-default'] as const) {
      const expanded = expandRoutesForLocales(scanned, { locales: ['en', 'de'], defaultLocale: 'en', strategy })
      const stamped = applyModeInference(expanded).filter((r) => !r.isLayout)

      expect(stamped).toHaveLength(4)
      for (const page of stamped) {
        const expected = page.filePath === 'team/index.tsx' ? '"ssr"' : '"ssg"'
        expect(page.exports?.renderModeLiteral, `${strategy} ${page.urlPath}`).toBe(expected)
      }
    }
  })

  it('a .server.* loader selects the server pipeline, as it selects ssr for its page', async () => {
    routes({
      'index.tsx': PAGE,
      'data.tsx': PAGE,
      'data.server.ts': 'export const serverLoader = async () => 1\n',
    })

    expect(await modes()).toEqual({ '/': 'ssg', '/data': 'ssr' })
    expect(pipeline()).toBe('ssr')
  })
})

describe('build warning: prerendered pages that route middleware covers', () => {
  const warningFor = async (appMode: RenderMode | 'auto', rules?: RouteRules): Promise<string> => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await warnStaticMiddleware(dir, appMode, rules)
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1)

    return warn.mock.calls.join('\n')
  }

  it.each(['auto', 'ssr', 'isr'] as const)("mode '%s': names each page and the files with the middleware", async (appMode) => {
    routes({
      'index.tsx': PAGE,
      'team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'team/handbook.tsx': PAGE + "export const renderMode = 'ssg'\n",
      'team/live.tsx': PAGE,
      'own.tsx': PAGE + MIDDLEWARE + "export const renderMode = 'ssg'\n",
      'ruled/_layout.tsx': LAYOUT + MIDDLEWARE,
      'ruled/page.tsx': PAGE + MIDDLEWARE,
    })
    const text = await warningFor(appMode, { '/ruled/**': { renderMode: 'ssg' } })

    expect(text).toContain('/team/handbook (team/handbook.tsx), middleware in team/_layout.tsx')
    expect(text).toContain('/own (own.tsx), middleware in own.tsx')
    expect(text).toContain('/ruled/page (ruled/page.tsx), middleware in ruled/page.tsx, ruled/_layout.tsx')
    expect(text).not.toContain('/team/live')
    expect(text).toContain("export const renderMode = 'ssr'")
  })

  it("mode 'ssg': a static app has no server, so the fix is the app mode", async () => {
    routes({ '_layout.tsx': LAYOUT + MIDDLEWARE, 'index.tsx': PAGE })
    const text = await warningFor('ssg')

    expect(text).toContain('/ (index.tsx), middleware in _layout.tsx')
    expect(text).toContain("zero({ mode: 'ssr' })")
    // Declaring 'ssr' on a route of a static app is a build error.
    expect(text).not.toContain('export const renderMode')
  })

  it('is silent when no prerendered page has middleware', async () => {
    routes({
      'index.tsx': PAGE + "export const renderMode = 'ssg'\n",
      'team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'team/index.tsx': PAGE,
      'team/cached.tsx': PAGE + "export const renderMode = 'isr'\n",
      'team/shell.tsx': PAGE + "export const renderMode = 'spa'\n",
      'staff/_layout.tsx': LAYOUT + GUARD,
      'staff/index.tsx': PAGE + "export const renderMode = 'ssg'\n",
    })

    expect(await warningFor('auto')).toBe('')
    rmSync(dir, { recursive: true })
    expect(await warningFor('auto')).toBe('')
  })
})
