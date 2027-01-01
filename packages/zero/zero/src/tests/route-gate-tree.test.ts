// @vitest-environment node
/**
 * The generated modules agree on which middleware guards which page.
 *
 * A route file's middleware runs when the router serves its page (by gate ids
 * on the records) and when its pattern matches the page's path; its `action`
 * only when the router serves its page. So the two generated modules (the
 * routes, the middleware entries) have to put the same id on the same file.
 * This writes a routes tree, generates both modules as the server build does,
 * evaluates them, sends every page URL in every locale strategy through the
 * request pipeline, and compares the middleware that runs with the files the
 * directory convention names: each `_layout` from the root down to the page's
 * directory, then the page itself.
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
import { _defineActionWithId, _registerActionRoutes, _resetActions } from '../internal'
import { createRequestPipeline, runRequestPipeline } from '../pipeline'
import type { RouteMiddlewareEntry } from '../types'

const LAYOUT = 'export const middleware = 1\nexport const layout = 1\n'
const GUARDED = 'export const middleware = 1\nexport default 1\n'
const ACTION = 'export const action = 1\nexport default 1\n'
const GUARDED_ACTION = 'export const middleware = 1\nexport const action = 1\nexport default 1\n'
const PLAIN = 'export default 1\n'

const FILES: Record<string, string> = {
  '_layout.tsx': LAYOUT,
  'index.tsx': ACTION,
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
  'docs/[...slug].tsx': GUARDED_ACTION,
  // `/docs/a%2Fb` is the page above, `/docs/a/b` this one.
  'docs/a/b.tsx': ACTION,
  // A page without middleware beside a guarded catch-all.
  'team/[...rest].tsx': GUARDED_ACTION,
  'team/users.tsx': PLAIN,
  // The router takes the pattern of the second one, as a path, to the first.
  'files/[id].tsx': PLAIN,
  'files/[...path].tsx': GUARDED,
  // Public pages beside a guarded layout at the same URL.
  'account.tsx': ACTION,
  'account/_layout.tsx': LAYOUT,
  'account/settings.tsx': PLAIN,
  '(staff)/_layout.tsx': LAYOUT,
  '(staff)/audit.tsx': PLAIN,
  // A layout with no page under it: its not-found page stands in it.
  'empty/_layout.tsx': LAYOUT,
  'empty/_404.tsx': PLAIN,
}

/** The action a page module declares, by its id. */
const DECLARED = {
  tree_action: 'files/[...path].tsx',
  area_action: 'admin/users/[id].tsx',
  account_action: 'account.tsx',
  home_action: 'index.tsx',
  staff_action: '(staff)/audit.tsx',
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
  '/docs/x/y': ['_layout.tsx', 'docs/[...slug].tsx'],
  '/docs/a/b': ['_layout.tsx', 'docs/a/b.tsx'],
  '/docs/a%2Fb': ['_layout.tsx', 'docs/[...slug].tsx'],
  '/team/users': ['_layout.tsx', 'team/users.tsx'],
  '/files/one': ['_layout.tsx', 'files/[id].tsx'],
  '/files/one/two': ['_layout.tsx', 'files/[...path].tsx'],
  '/account': ['_layout.tsx', 'account.tsx'],
  '/account/settings': ['_layout.tsx', 'account/_layout.tsx', 'account/settings.tsx'],
  '/audit': ['_layout.tsx', '(staff)/_layout.tsx', '(staff)/audit.tsx'],
  '/empty': ['_layout.tsx', 'empty/_layout.tsx'],
  '/empty/unknown': ['_layout.tsx', 'empty/_layout.tsx'],
}

/** Page URL → the files whose pattern matches it too: their middleware also runs. */
const ALSO: Record<string, string[]> = {
  '/admin/unknown': [],
  '/admin/users/new': ['admin/users/[id].tsx'],
  '/docs/a/b': ['docs/[...slug].tsx'],
  '/team/users': ['team/[...rest].tsx'],
  '/files/one': ['files/[...path].tsx'],
}

let dir = ''

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'route-gate-tree-'))
  for (const [file, source] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), source)
  }
})

beforeAll(() => {
  for (const id of Object.keys(DECLARED)) _defineActionWithId(id, async () => 'ran')
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
  _resetActions()
})

/**
 * Evaluate a generated module: its imports become stubs. A `middleware` or
 * `action` import becomes a function that records its file, the registration
 * of the actions' pages is the real one; everything else is inert (nothing
 * renders here).
 */
function evaluate<T>(code: string, name: string, ran: string[]): T {
  const stubs: string[] = []
  const body = code
    .replace(/^import\s+(.+?)\s+from\s+(["'].*?["'])\s*;?$/gm, (_all, clause: string, from: string) => {
      const file = (JSON.parse(from.startsWith("'") ? `"${from.slice(1, -1)}"` : from) as string).replace(`${dir}/`, '')
      for (const part of clause.replace(/[{}]/g, '').split(',')) {
        const words = part.trim().split(/\s+/)
        const binding = words.at(-1) as string
        if (binding === '_registerActionRoutes') continue
        const guards = words[0] === 'middleware'
        stubs.push(`const ${binding} = ${guards ? `() => { ran.push(${JSON.stringify(file)}) }` : `inert(${JSON.stringify(file)})`}`)
      }

      return ''
    })
    .replace(/import\(/g, 'lazyImport(')
    .replace(/^export const /gm, 'const ')

  return new Function('ran', 'inert', 'lazyImport', '_registerActionRoutes', `${stubs.join('\n')}\n${body}\nreturn ${name}`)(
    ran,
    (file: string) => Object.assign(() => file, { file }),
    async () => ({}),
    _registerActionRoutes,
  ) as T
}

async function guardsOf(i18n?: I18nRoutingConfig, runs = false) {
  const ran: string[] = []
  const scanned = await scanRouteFilesWithExports(dir, 'ssr')
  const files = i18n ? expandRoutesForLocales(scanned, i18n) : scanned
  const routes = evaluate<RouteRecord[]>(generateRouteModuleFromRoutes(files, dir, { serverLoaders: true }), 'routes', ran)
  const actions = new Map(Object.entries(DECLARED).map(([id, file]) => [id, join(dir, file)]))
  const code = generateMiddlewareModule(Object.keys(FILES), dir, actions)
  const routeMiddleware = evaluate<RouteMiddlewareEntry[]>(code, 'routeMiddleware', ran)
  const config = i18n ? { i18n: { ...i18n, detectLocale: false } } : {}
  // Without the action endpoints a post falls through, and what the gates left can be read.
  const pipeline = createRequestPipeline({ routes, routeMiddleware, config, ...(runs ? {} : { actions: false }) })

  return async (path: string, method = 'GET') => {
    ran.length = 0
    const req = new Request(`http://localhost${path}`, { method, headers: { origin: 'http://localhost' } })
    const locals: Record<string, unknown> = {}
    const ctx = { req, url: new URL(req.url), path, locals, islandLocals: {}, headers: new Headers() }
    const answer = await runRequestPipeline(pipeline, ctx as MiddlewareContext)
    // An action's own answer, or the redirect back to the page a form was posted to.
    expect(answer?.status, path).toBe(runs ? (path.includes('?') ? 303 : 200) : undefined)
    const action = locals['zero:routeAction'] as { file: string } | undefined

    return { files: [...ran].sort(), action: action?.file }
  }
}

const guards = (page: string, also = ALSO[page] ?? []): string[] =>
  [...new Set([...(PAGES[page] as string[]), ...also])].filter((file) => FILES[file]?.includes('middleware')).sort()

const at = (locale: string, page: string): string => (page === '/' ? `/${locale}` : `/${locale}${page}`)
const LOCALES = { locales: ['en', 'it'], defaultLocale: 'en' }

describe('the middleware of a page is what its directories name', () => {
  it('without locales', async () => {
    const guardOf = await guardsOf()
    for (const page of Object.keys(PAGES)) expect((await guardOf(page)).files, page).toEqual(guards(page))
  })

  it('locales, the default one unprefixed', async () => {
    const guardOf = await guardsOf({ ...LOCALES, strategy: 'prefix-except-default' })
    // `/it/admin` is two files here: `it/admin.tsx`, and `admin/index.tsx` in
    // Italian. The router serves the first, and the guards of both run.
    const both = ['admin/_layout.tsx', 'admin/index.tsx']
    for (const page of Object.keys(PAGES)) {
      expect((await guardOf(page)).files, page).toEqual(guards(page, page === '/it/admin' ? both : undefined))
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

  it.each([
    ['/admin/users/new', 'admin/users/new.tsx'],
    ['/admin/users/7', undefined],
    ['/docs/x/y', 'docs/[...slug].tsx'],
    ['/docs/a/b', 'docs/a/b.tsx'],
    ['/docs/a%2Fb', 'docs/[...slug].tsx'],
    ['/team/users', undefined],
  ])("a post to %s runs the served page's own action: %s", async (path, action) => {
    for (const i18n of [undefined, { ...LOCALES, strategy: 'prefix-except-default' as const }]) {
      const guardOf = await guardsOf(i18n)
      expect((await guardOf(path, 'POST')).action).toBe(action)
      if (i18n) expect((await guardOf(at('it', path), 'POST')).action).toBe(action)
    }
  })

  it.each(Object.entries(DECLARED))('the action %s is guarded as its page, %s', async (id, file) => {
    const layouts: Record<string, string[]> = { area_action: ['admin/_layout.tsx'], staff_action: ['(staff)/_layout.tsx'] }
    const own = ['_layout.tsx', ...(layouts[id] ?? []), file].filter((name) => FILES[name]?.includes('middleware'))
    for (const i18n of [undefined, { ...LOCALES, strategy: 'prefix-except-default' as const }, { ...LOCALES, strategy: 'prefix' as const }]) {
      const guardOf = await guardsOf(i18n, true)
      const at = `/_zero/actions/${id}`
      expect((await guardOf(at, 'POST')).files, at).toEqual([...own].sort())
      // Posted to another page: the guards of that one too, and no others.
      const elsewhere = `/about?_action=${id}`
      expect((await guardOf(elsewhere, 'POST')).files, elsewhere).toEqual([...own, 'about.tsx'].sort())
    }
  })
})

describe('the client routes module', () => {
  it('does not carry the id of a page', async () => {
    const files = await scanRouteFilesWithExports(dir, 'ssr')
    const tags = (serverLoaders: boolean) =>
      generateRouteModuleFromRoutes(files, dir, { serverLoaders }).match(/\]: "g[0-9a-z]+"/g)?.length
    const layouts = Object.keys(FILES).filter((file) => file.endsWith('_layout.tsx')).length
    const pages = Object.entries(FILES).filter(([file, source]) => !file.endsWith('_layout.tsx') && source !== PLAIN).length
    expect([tags(false), tags(true)]).toEqual([layouts, layouts + pages])
  })
})
