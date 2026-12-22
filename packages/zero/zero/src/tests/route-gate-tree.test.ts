// @vitest-environment node
/**
 * The generated modules agree on which middleware guards which page.
 *
 * Route middleware is decided by gate ids on the records the router resolves,
 * so the two generated modules (the routes, the middleware entries) have to
 * put the same id on the same file. This writes a routes tree, generates both
 * modules as the server build does, evaluates them, and compares, for every
 * page URL in every locale strategy, the middleware that runs with the files
 * the directory convention names: each `_layout` from the root down to the
 * page's directory, then the page itself.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { RouteRecord } from '@pyreon/router'
import type { MiddlewareContext } from '@pyreon/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateMiddlewareModule, generateRouteModuleFromRoutes, scanRouteFilesWithExports } from '../fs-router'
import type { I18nRoutingConfig } from '../i18n-routing'
import { expandRoutesForLocales } from '../i18n-routing'
import { createRouteMiddlewareDispatcher } from '../pipeline'
import type { RouteMiddlewareEntry } from '../types'

const LAYOUT = 'export const middleware = 1\nexport const layout = 1\n'
const GUARDED = 'export const middleware = 1\nexport default 1\n'
const ACTION = 'export const action = 1\nexport default 1\n'
const PLAIN = 'export default 1\n'

const FILES: Record<string, string> = {
  '_layout.tsx': LAYOUT,
  'index.tsx': PLAIN,
  'about.tsx': GUARDED,
  // The first segment is also a locale.
  'it/admin.tsx': GUARDED,
  'it/_layout.tsx': LAYOUT,
  'admin/_layout.tsx': LAYOUT,
  'admin/index.tsx': GUARDED,
  'admin/_404.tsx': PLAIN,
  'admin/users/[id].tsx': GUARDED,
  // The pattern of `[id].tsx` matches this URL too.
  'admin/users/new.tsx': ACTION,
  '(app)/_layout.tsx': LAYOUT,
  '(app)/dashboard.tsx': GUARDED,
  'docs/[...slug].tsx': GUARDED,
}

/** Page URL (no locale) → the files whose middleware guards it. */
const PAGES: Record<string, string[]> = {
  '/': ['_layout.tsx'],
  '/about': ['_layout.tsx', 'about.tsx'],
  '/it/admin': ['_layout.tsx', 'it/_layout.tsx', 'it/admin.tsx'],
  '/admin': ['_layout.tsx', 'admin/_layout.tsx', 'admin/index.tsx'],
  '/admin/unknown': ['_layout.tsx', 'admin/_layout.tsx'],
  '/admin/users/7': ['_layout.tsx', 'admin/_layout.tsx', 'admin/users/[id].tsx'],
  '/admin/users/new': ['_layout.tsx', 'admin/_layout.tsx', 'admin/users/new.tsx'],
  '/dashboard': ['_layout.tsx', '(app)/_layout.tsx', '(app)/dashboard.tsx'],
  '/docs/a/b': ['_layout.tsx', 'docs/[...slug].tsx'],
}

let dir = ''

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'route-gate-tree-'))
  for (const [file, source] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), source)
  }
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

/**
 * Evaluate a generated module: its imports become stubs. A `middleware` or
 * `action` import becomes a function that records its file; everything else is
 * inert (nothing renders here).
 */
function evaluate<T>(code: string, name: string, ran: string[]): T {
  const stubs: string[] = []
  const body = code
    .replace(/^import\s+(.+?)\s+from\s+(["'].*?["'])\s*;?$/gm, (_all, clause: string, from: string) => {
      const file = (JSON.parse(from.startsWith("'") ? `"${from.slice(1, -1)}"` : from) as string).replace(`${dir}/`, '')
      for (const part of clause.replace(/[{}]/g, '').split(',')) {
        const words = part.trim().split(/\s+/)
        const binding = words.at(-1) as string
        const guards = words[0] === 'middleware'
        stubs.push(`const ${binding} = ${guards ? `() => { ran.push(${JSON.stringify(file)}) }` : `inert(${JSON.stringify(file)})`}`)
      }

      return ''
    })
    .replace(/import\(/g, 'lazyImport(')
    .replace(/^export const /gm, 'const ')

  return new Function('ran', 'inert', 'lazyImport', `${stubs.join('\n')}\n${body}\nreturn ${name}`)(
    ran,
    (file: string) => Object.assign(() => file, { file }),
    async () => ({}),
  ) as T
}

async function guardsOf(i18n?: I18nRoutingConfig) {
  const ran: string[] = []
  const scanned = await scanRouteFilesWithExports(dir, 'ssr')
  const files = i18n ? expandRoutesForLocales(scanned, i18n) : scanned
  const routes = evaluate<RouteRecord[]>(generateRouteModuleFromRoutes(files, dir, { serverLoaders: true }), 'routes', ran)
  const entries = evaluate<RouteMiddlewareEntry[]>(generateMiddlewareModule(Object.keys(FILES), dir), 'routeMiddleware', ran)
  const dispatch = createRouteMiddlewareDispatcher(entries, i18n ? { i18n } : {}, routes)

  return async (path: string, method = 'GET') => {
    ran.length = 0
    const req = new Request(`http://localhost${path}`, { method })
    const locals: Record<string, unknown> = {}
    await dispatch({ req, url: new URL(req.url), path, locals, headers: new Headers() } as unknown as MiddlewareContext)
    const action = locals['zero:routeAction'] as { file: string } | undefined

    return { files: [...ran].sort(), action: action?.file }
  }
}

const guards = (page: string): string[] =>
  (PAGES[page] as string[]).filter((file) => FILES[file]?.includes('middleware')).sort()

const at = (locale: string, page: string): string => (page === '/' ? `/${locale}` : `/${locale}${page}`)
const LOCALES = { locales: ['en', 'it'], defaultLocale: 'en' }

describe('the middleware of a page is what its directories name', () => {
  it('without locales', async () => {
    const guardOf = await guardsOf()
    for (const page of Object.keys(PAGES)) expect((await guardOf(page)).files, page).toEqual(guards(page))
  })

  it('locales, the default one unprefixed', async () => {
    const guardOf = await guardsOf({ ...LOCALES, strategy: 'prefix-except-default' })
    for (const page of Object.keys(PAGES)) {
      expect((await guardOf(page)).files, page).toEqual(guards(page))
      // `/it/admin` is two files here: `it/admin.tsx`, and `admin/index.tsx`
      // in Italian. The router serves the first; its guards are asserted above.
      if (page === '/admin') continue
      // The router nests every Italian page under the folder `it`, so
      // `it/_layout.tsx` renders around it, and guards it.
      const nested = [...new Set([...guards(page), 'it/_layout.tsx'])].sort()
      expect((await guardOf(at('it', page))).files, at('it', page)).toEqual(nested)
    }
  })

  it('locales, every one prefixed', async () => {
    const guardOf = await guardsOf({ ...LOCALES, strategy: 'prefix' })
    for (const page of Object.keys(PAGES)) {
      for (const locale of LOCALES.locales) {
        expect((await guardOf(at(locale, page))).files, at(locale, page)).toEqual(guards(page))
      }
    }
  })

  it("a post runs the served page's own action", async () => {
    const guardOf = await guardsOf()
    expect((await guardOf('/admin/users/new', 'POST')).action).toBe('admin/users/new.tsx')
    expect((await guardOf('/admin/users/7', 'POST')).action).toBeUndefined()
  })
})

describe('the client routes module', () => {
  it('does not carry the id of a page', async () => {
    const files = await scanRouteFilesWithExports(dir, 'ssr')
    const tags = (serverLoaders: boolean) =>
      generateRouteModuleFromRoutes(files, dir, { serverLoaders }).match(/\]: "g[0-9a-z]+"/g)?.length
    const layouts = Object.keys(FILES).filter((file) => file.endsWith('_layout.tsx')).length
    const pages = Object.entries(FILES).filter(([, source]) => source === GUARDED || source === ACTION).length
    expect([tags(false), tags(true)]).toEqual([layouts, layouts + pages])
  })
})
