/**
 * `mode: 'auto'` reads a page together with every `_layout` above it, and the
 * build stops at a written page with middleware, and names those that a guard
 * covers.
 */
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { validateZeroConfig } from '../config-validation'
import {
  applyModeInference,
  collectFileRouteModes,
  invalidateRouteScanCache,
  resolveAutoModeSync,
  scanRouteFilesWithExports,
} from '../fs-router'
import { expandRoutesForLocales } from '../i18n-routing'
import type { RouteRules } from '../route-modes'
import { checkStaticGates } from '../static-gate-check'
import type { RenderMode, ZeroConfig } from '../types'

const PAGE = 'export default () => null\n'
const LAYOUT = 'export const layout = () => null\n'
const MIDDLEWARE = 'export const middleware = () => undefined\n'
const GUARD = 'export const guard = () => true\n'
const LOADER = 'export const loader = async () => ({})\n'
const PATHS = "export const getStaticPaths = () => [{ params: { slug: 'a' } }]\n"

/** The routes directory of the test's app: `<root>/src/routes`. */
let dir: string

/** Write route files into the test's routes directory. */
function routes(files: Record<string, string>): void {
  for (const [file, source] of Object.entries(files)) {
    const full = join(dir, file)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, source)
  }
  // A build reads the folder once, and a test may change it.
  invalidateRouteScanCache(dir)
}

async function modes(appMode: RenderMode | 'auto' = 'auto', rules?: RouteRules): Promise<Record<string, string>> {
  const entries = await collectFileRouteModes(dir, appMode, rules)

  return Object.fromEntries(entries.map((e) => [e.pattern, e.mode]))
}

const pipeline = () => resolveAutoModeSync(dir, undefined, { existsSync, readdirSync, readFileSync, statSync }).mode

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'pyreon-layout-chain-')), 'src/routes')
  mkdirSync(dir, { recursive: true })
})

afterEach(() => {
  rmSync(join(dir, '../..'), { recursive: true, force: true })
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

  it('two layout files in one directory both count until the build refuses them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const [first, second] of [
      [MIDDLEWARE, ''],
      ['', MIDDLEWARE],
    ]) {
      routes({ 'team/_layout.ts': LAYOUT + first, 'team/_layout.tsx': LAYOUT + second, 'team/index.tsx': PAGE })
      invalidateRouteScanCache()
      expect(await modes()).toEqual({ '/team': 'ssr' })
    }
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

describe('written pages that middleware or a guard covers', () => {
  /** The info lines of the last build. */
  let infos: string[] = []
  /** What a build prints that wrote these paths. */
  const warningsFor = async (rendered: string[], config: ZeroConfig = { mode: 'ssr' }, shells: string[] = []): Promise<string[]> => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    infos = []
    try {
      await checkStaticGates(join(dir, '../..'), config, { rendered, shells }, (text) => infos.push(text))

      return warn.mock.calls.map(String)
    } finally {
      warn.mockRestore()
    }
  }
  /** Why such a build stops, or '' when it does not. */
  const stopFor = (...args: Parameters<typeof warningsFor>): Promise<string> =>
    warningsFor(...args).then(
      () => '',
      (error: Error) => error.message,
    )
  /** The one warning of such a build, or ''. */
  const warningFor = async (...args: Parameters<typeof warningsFor>): Promise<string> => {
    const calls = await warningsFor(...args)
    expect(calls.length).toBeLessThanOrEqual(1)

    return calls.join('\n')
  }
  const lines = (text: string) => text.split('\n').filter((line) => /^ {4}• (?:\/|every)/.test(line)).map((line) => line.slice(6))

  it('stops at each written page with middleware and names the files, whatever made it static, and no page that was not written', async () => {
    routes({
      'index.tsx': PAGE,
      'team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'team/handbook.tsx': `${PAGE}const mode = 'ssg'\nexport const renderMode = mode\n`,
      'team/live.tsx': PAGE,
      'own/_layout.tsx': LAYOUT + MIDDLEWARE + GUARD,
      'own/[id].tsx': PAGE + MIDDLEWARE,
      'staff/_layout.tsx': LAYOUT + GUARD,
      'staff/index.tsx': PAGE,
    })
    const written = ['/', '/team/handbook', '/own/a', '/own/b', '/staff']
    const stop = await stopFor(written)

    expect(lines(stop)).toEqual([
      '/team/handbook (team/handbook.tsx): middleware in team/_layout.tsx',
      '/own/a, /own/b (own/[id].tsx): middleware in own/[id].tsx, own/_layout.tsx',
    ])
    expect(stop).toContain("export const renderMode = 'ssr'")
    expect(stop).toContain('zero({ ssg: { withoutMiddleware: ["/team/handbook", "/own/*"] } })')

    // The answer it proposes: the guards are left.
    const text = await warningFor(written, { mode: 'ssr', ssg: { withoutMiddleware: ['/team/handbook', '/own/*'] } })
    expect(lines(text)).toEqual(['/own/a, /own/b (own/[id].tsx): guard in own/_layout.tsx', '/staff (staff/index.tsx): guard in staff/_layout.tsx'])
    expect(text).toContain('A guard ran once, during the build')
    expect(text).toContain("export const renderMode = 'ssr'")
    expect(text).not.toContain('Middleware does not run')
  })

  it('a page that comes later under such a layout stops the build again', async () => {
    const config: ZeroConfig = { mode: 'ssr', ssg: { withoutMiddleware: ['/', '/team/handbook', '/team/faq/**'] } }
    const files = { 'index.tsx': PAGE + MIDDLEWARE, 'team/_layout.tsx': LAYOUT + MIDDLEWARE, 'team/handbook.tsx': PAGE, 'team/faq/[...slug].tsx': PAGE }
    const written = ['/', '/team/handbook', '/team/faq', '/team/faq/a/b']
    routes(files)
    expect(await stopFor(written, config)).toBe('')

    routes({ ...files, 'team/salaries.tsx': PAGE })
    expect(lines(await stopFor([...written, '/team/salaries'], config))).toEqual(['/team/salaries (team/salaries.tsx): middleware in team/_layout.tsx'])
  })

  it('the pattern it proposes for each kind of page', async () => {
    routes({ '_layout.tsx': LAYOUT + MIDDLEWARE, 'index.tsx': PAGE, '(open)/faq/[...slug].tsx': PAGE, 'team/[id]/notes.tsx': PAGE, '[...rest].tsx': PAGE })
    const stop = await stopFor(['/', '/faq/a', '/faq/a/b', '/team/1/notes', '/any/x', '/any/y'])

    // A page for every other URL is named by its paths: `/**` is no pattern of the option.
    expect(stop).toContain('withoutMiddleware: ["/", "/faq/**", "/team/*/notes", "/any/x", "/any/y"]')
    expect(stop).toMatch(/\n {6}\[\.\.\.rest\]\.tsx answers every address, so name its pages, or their folders/)
  })

  it('the answer it prints is code that zero() takes, and it answers for every page that it names', async () => {
    routes({
      '_layout.tsx': LAYOUT + MIDDLEWARE,
      'index.tsx': PAGE,
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}.tsx`, PAGE])),
      "it's.tsx": PAGE,
      '[top]/[...rest].tsx': PAGE,
      '[...slug].tsx': PAGE,
    })
    const many = Array.from({ length: 12 }, (_, i) => `/docs/part-${i}/a`)
    const flat = Array.from({ length: 12 }, (_, i) => `/flat-${i}`)
    const written = [...Array.from({ length: 12 }, (_, i) => `/p${i}`), "/it's", ...many, '/', ...flat, '/de/docs/part-1/a']
    const config: ZeroConfig = { mode: 'ssr', i18n: { locales: ['en', 'de'], defaultLocale: 'en' } }
    const stop = await stopFor(written, config)
    const printed = /zero\(\{ ssg: \{ withoutMiddleware: (\[.*\]) \} \}\)/.exec(stop)![1]!
    const withoutMiddleware = JSON.parse(printed) as string[]

    expect(withoutMiddleware.filter((pattern) => !/^\/(?:p|flat-)\d+$/.test(pattern)).sort()).toEqual(['/', '/docs/**', "/it's"])
    const answered: ZeroConfig = { ...config, ssg: { withoutMiddleware } }
    expect(() => validateZeroConfig(answered)).not.toThrow()
    expect(await stopFor(written, answered)).toBe('')
    expect(lines(await stopFor([...written, '/later'], answered))).toEqual(['/later ([...slug].tsx): middleware in _layout.tsx'])
  })

  it('a pattern has the same meaning however the name of the page is written', async () => {
    routes({ 'any/_layout.tsx': LAYOUT + MIDDLEWARE, 'any/[name].tsx': PAGE })
    for (const names of [['caf\u00e9', 'cafe\u0301', 'caf%C3%A9'], ['a b', 'a%20b'], ['@me', '%40me'], ['100%25', '100%']]) {
      for (const pattern of names) {
        for (const name of names) expect([pattern, name, await stopFor([`/any/${name}`], { mode: 'ssr', ssg: { withoutMiddleware: [`/any/${pattern}`] } })]).toEqual([pattern, name, ''])
        expect(await stopFor(['/any/other'], { mode: 'ssr', ssg: { withoutMiddleware: [`/any/${pattern}`] } })).not.toBe('')
      }
    }
    expect(await stopFor(['/any/a%2Fb'], { mode: 'ssr', ssg: { withoutMiddleware: ['/any/a/b'] } })).not.toBe('')
  })

  it('an address with a _layout and no page of its own stops the build too, and asks for the page', async () => {
    routes({
      'index.tsx': PAGE,
      'dash/_layout.tsx': LAYOUT + MIDDLEWARE,
      'dash/[id].tsx': PAGE,
      'dash/inner/_layout.tsx': LAYOUT,
      'dash/inner/[...rest].tsx': PAGE,
      'open/_layout.tsx': LAYOUT,
      'open/[id].tsx': PAGE,
      '_404.tsx': PAGE,
    })
    const stop = await stopFor(['/', '/dash', '/dash/inner', '/open', '/typo'])
    expect(stop).toMatch(/^\[Pyreon\] SSG: these prerendered addresses have no page of their own/)
    expect(lines(stop)).toEqual(['/dash: middleware in dash/_layout.tsx', '/dash/inner: middleware in dash/_layout.tsx'])
    expect(stop).toContain('Add the page (dash/index.tsx, dash/inner/index.tsx), or take the address out of ssg.paths or getStaticPaths.')
    // The answers for a page do not fit.
    expect(stop).not.toMatch(/withoutMiddleware|renderMode/)
    expect(lines(await stopFor(['/dash', '/dash/1']))).toEqual(['/dash/1 (dash/[id].tsx): middleware in dash/_layout.tsx', '/dash: middleware in dash/_layout.tsx'])

    routes({ 'dash/index.tsx': PAGE })
    expect(lines(await stopFor(['/dash']))).toEqual(['/dash (dash/index.tsx): middleware in dash/_layout.tsx'])
  })

  it('a guard alone: the ISR cache is no way out', async () => {
    routes({ 'staff.tsx': PAGE + GUARD })
    const text = await warningFor(['/staff'])

    expect(lines(text)).toEqual(['/staff (staff.tsx): guard in staff.tsx'])
    expect(text).not.toContain("'isr'")
    expect(text).not.toContain('Middleware does not run')
  })

  it('every locale of a page, and one pattern for all of them', async () => {
    routes({ '_layout.tsx': LAYOUT, 'open.tsx': PAGE, 'team/_layout.tsx': LAYOUT + MIDDLEWARE, 'team/index.tsx': PAGE })
    const written = ['/open', '/de/open', '/en/team', '/team', '/de/team/']
    for (const strategy of ['prefix', 'prefix-except-default'] as const) {
      const config: ZeroConfig = { mode: 'ssr', i18n: { locales: ['en', 'de'], defaultLocale: 'en', strategy } }
      const text = await stopFor(written, config)
      const english = strategy === 'prefix' ? '/en/team' : '/team'
      expect(lines(text)).toEqual([`${english}, /de/team/ (team/index.tsx): middleware in team/_layout.tsx`])
      expect(text).toContain('withoutMiddleware: ["/team"]')

      expect(await stopFor(written, { ...config, ssg: { withoutMiddleware: ['/team'] } })).toBe('')
      expect(lines(await stopFor(written, { ...config, ssg: { withoutMiddleware: [english] } }))).toEqual(
        // Without a language it is the page in every language.
        strategy === 'prefix' ? ['/de/team/ (team/index.tsx): middleware in team/_layout.tsx'] : [],
      )
    }
  })

  it('an adapter that deploys files only: the fix names a server too, in every mode', async () => {
    for (const [covered, textFor] of [[MIDDLEWARE, stopFor], [GUARD, warningFor]] as const) {
      routes({ 'index.tsx': PAGE + covered })
      for (const config of [{ mode: 'ssr' }, { mode: 'ssg' }, { mode: 'ssr', _autoMode: true }] satisfies ZeroConfig[]) {
        const text = await textFor(['/'], { ...config, adapter: 'static' })
        expect(text).toMatch(/zero\(\{ mode: 'ssr' \}\) with an adapter that deploys/)
        // Declaring it on the page is a build error with this adapter.
        expect(text).not.toContain('renderMode')
      }
      expect(await textFor(['/'], { mode: 'ssg', _autoMode: true })).toContain("export const renderMode = 'ssr'")
    }
  })

  it("mode 'ssg': a static app has no server, so the fix is the app mode; a shell's guard runs in the browser", async () => {
    routes({ '_layout.tsx': LAYOUT + MIDDLEWARE + GUARD, 'index.tsx': PAGE, 'app.tsx': PAGE })
    const stop = await stopFor(['/'], { mode: 'ssg' }, ['/app'])
    // The file of a shell holds nothing of the page.
    const text = await warningFor(['/'], { mode: 'ssg', ssg: { withoutMiddleware: ['/'] } }, ['/app'])

    expect(lines(stop)).toEqual(['/ (index.tsx): middleware in _layout.tsx'])
    expect(lines(text)).toEqual(['/ (index.tsx): guard in _layout.tsx', '/app (app.tsx): middleware in _layout.tsx'])
    for (const said of [stop, text]) {
      expect(said).toContain("zero({ mode: 'ssr' })")
      // Declaring 'ssr' on a route of a static app is a build error.
      expect(said).not.toContain('export const renderMode')
    }
  })

  const FROM_ZERO = `import { cacheMiddleware, securityHeaders, varyEncoding } from '@pyreon/zero/cache'
import { compressionMiddleware } from '@pyreon/zero/compression'
import { corsMiddleware } from '@pyreon/zero/cors'
import { cspMiddleware } from '@pyreon/zero/csp'
import { loggerMiddleware as log } from '@pyreon/zero/logger'
import { compose, oncePerRequest } from '@pyreon/zero/middleware'
import { createPreviewHandler, previewMiddleware } from '@pyreon/zero/preview'
import { rateLimitMiddleware } from '@pyreon/zero/rate-limit'
import { createServer, requireUser, seoMiddleware, sessionMiddleware } from '@pyreon/zero/server'
import * as zero from '@pyreon/zero/server'
import { webVitalsEndpoint } from '@pyreon/zero/web-vitals'
import { oncePerRequest as once } from '@pyreon/server'
`
  const entry = (options: string) => `${FROM_ZERO}export default createServer({ routes, ${options} })\n`

  it('app-wide middleware of the server entry covers every written page', async () => {
    routes({ 'index.tsx': PAGE, '../entry-server.ts': entry('middleware: [securityHeaders(), gate]') })
    const paths = ['/', ...Array.from({ length: 11 }, (_, index) => `/p${index}`)]
    expect(lines(await warningFor(paths))).toEqual([
      'every prerendered page (/, /p0, /p1, /p2, /p3, /p4, /p5, /p6, /p7, /p8 and 2 more): middleware in src/entry-server.ts',
    ])
    // Pages that the app says need no middleware are not in it.
    expect(lines(await warningFor(['/', '/p0', '/p1'], { mode: 'ssr', ssg: { withoutMiddleware: ['/', '/p1'] } }))).toEqual([
      'every prerendered page (/p0): middleware in src/entry-server.ts',
    ])
    expect(await warningFor(['/p1'], { mode: 'ssr', ssg: { withoutMiddleware: ['/p1'] } })).toBe('')

    // zero's own middleware lets every request through, whatever its options and its local name.
    for (const options of [
      '',
      'middleware: []',
      'middleware: [securityHeaders(), varyEncoding(), log()]',
      "middleware: [securityHeaders(), log({ level: 'info' }), corsMiddleware({ origin: 'https://a.test' }), compressionMiddleware({ threshold: 1 })]",
      "middleware: [cacheMiddleware({ rules: [{ match: '/a', maxAge: 60 }] })]",
      'config: { middleware: [log({})] }',
      'middleware: [sessionMiddleware({ secret })]',
      "middleware: [createPreviewHandler({ secret, token }), previewMiddleware({ secret }), seoMiddleware({}), webVitalsEndpoint('/v', log)]",
      'middleware: [compose(sessionMiddleware({ secret }), compose(log()))]',
      'middleware: [oncePerRequest(sessionMiddleware({ secret })), once(compose(log()))]',
      'middleware: [on && securityHeaders(), (log() as Middleware)!]',
      'middleware: [zero.sessionMiddleware({ secret })]',
      '/* middleware: [gate] */',
    ]) {
      routes({ '../entry-server.ts': entry(options) })
      expect([await warningFor(paths), infos], options).toEqual(['', []])
    }
  })

  /** A server entry with other statements and the arguments of `createServer`. */
  const server = (args: string, statements = '') => `${FROM_ZERO}${statements}\nexport default createServer(${args})\n`

  it('a middleware that may refuse a request, in a list of the entry or behind a const of it', async () => {
    const lists = [
      '[on && gate]',
      '[log({}), gate()]',
      '[rateLimitMiddleware()]',
      '[...shared, gate]',
      '[sessionMiddleware({ secret }), requireUser()]',
      '[compose(log(), gate)]',
      '[oncePerRequest(gate)]',
      '[once(requireUser())]',
      '[on || securityHeaders()]',
      '[gate] as Middleware[]',
      '([gate] satisfies Middleware[])!',
      '[zero.requireUser()]',
      // Not members of the module.
      '[other.securityHeaders()]',
      '[log.securityHeaders()]',
      '[zero[securityHeaders]()]',
      '[zero.inner.securityHeaders()]',
    ]
    for (const source of [
      ...lists.map((list) => server(`{ routes, middleware: ${list} }`)),
      server('{ routes, config: { middleware: [gate] } }'),
      server('options', 'const options = { routes, middleware: [gate] }'),
      server('options', 'export const options: Options = { routes, config: { middleware: [gate] } }'),
      server('{ routes, config }', 'const config = { middleware: [gate] }'),
      server('{ routes, middleware }', 'const middleware = [securityHeaders(), gate]'),
      server('({ routes, middleware: [gate] }) satisfies CreateServerOptions'),
      server('{ routes, config: { middleware: [gate] } as ZeroConfig }'),
      server('options!', 'const options = { routes, middleware: [gate] } as const'),
      `${FROM_ZERO}export default (zero.createServer({ routes, middleware: [gate] }) as Handler)\n`,
      `${server('{ routes }')}export const admin = createServer({ routes, middleware: [gate] })\n`,
    ]) {
      routes({ 'index.tsx': PAGE, '../entry-server.ts': source })
      expect(await warningFor(['/']), source).toContain('every prerendered page (/): middleware in src/entry-server.ts')
      expect(infos, source).toEqual([])
    }
  })

  it('says that it cannot tell when the entry does not spell its middleware out', async () => {
    const line =
      '[Pyreon] The build cannot tell from src/entry-server.ts which middleware the app has. ' +
      'If it decides who may see a page: it does not run when a prerendered page is served as a file.'
    for (const source of [
      server('options', "import { options } from './options'"),
      server('makeOptions()'),
      server('{ routes, ...shared }'),
      server('{ middleware: [gate], ...shared }'),
      server('{ routes, middleware }', "import { middleware } from './middleware'"),
      server('{ routes, middleware: makeList() }'),
      server('{ routes, middleware: [securityHeaders(), ...shared] }'),
      server('{ routes, config }', "import { config } from './config'"),
      server('{ routes, config: { ...shared } }'),
      // Changed after its declaration, or not a constant.
      server('options', 'const options = { routes }\noptions.middleware = [gate]'),
      server('{ routes, middleware }', 'let middleware = [gate]\nmiddleware = [other]'),
      `${server('{ routes }')}export const second = createServer({ routes })\n`,
      server('{ routes, middleware: [compose(log(), ...shared)] }'),
      server('makeOptions() as CreateServerOptions'),
      `${FROM_ZERO}export default zero.createServer(options)\n`,
    ]) {
      routes({ 'index.tsx': PAGE, '../entry-server.ts': source })
      expect([await warningFor(['/']), infos], source).toEqual(['', [line]])
      expect([await warningFor([]), infos], source).toEqual(['', []])
    }
    // No createServer of zero in it.
    for (const source of ["export { default } from './server'\n", "import { createServer } from './create-server'\nexport default createServer(options)\n"]) {
      routes({ '../entry-server.ts': source })
      expect([await warningFor(['/']), infos], source).toEqual(['', []])
    }
  })

  it('reads the entry the build uses, and a function by its import', async () => {
    routes({ 'index.tsx': PAGE, '../entry-server.tsx': `${entry('middleware: [gate], notFoundComponent: Page')}const Page = () => <p />\n` })
    expect(await warningFor(['/'])).toContain('middleware in src/entry-server.tsx')
    // `render()` only: zero generates the server.
    routes({ '../entry-server.tsx': 'export default (middleware) => [middleware]\n' })
    expect(await warningFor(['/'])).toBe('')
    // The app's own function of that name.
    routes({ '../entry-server.ts': "import { createServer } from '@pyreon/zero/server'\nimport { log } from './log'\nexport default createServer({ middleware: [log()] })\n" })
    expect(await warningFor(['/'])).toContain('middleware in src/entry-server.ts')
  })

  it('a content security policy gets a line of its own, once, and only for written pages', async () => {
    const csp = /^\[Pyreon\] `cspMiddleware` in src\/entry-server\.ts does not run when a prerendered page is served as a file.*Set the header at your host or CDN\.$/
    const policy = "cspMiddleware({ directives: { defaultSrc: [\"'self'\"] } })"
    routes({ 'index.tsx': PAGE, 'open.tsx': PAGE, '../entry-server.ts': entry(`middleware: [securityHeaders(), ${policy}]`) })
    expect(await warningsFor(['/', '/open'])).toEqual([expect.stringMatching(csp)])
    expect(await warningsFor([])).toEqual([])

    // Beside the line of an entry that is not spelled out.
    routes({ '../entry-server.ts': server('{ routes, middleware }', `const middleware = [${policy}]`) })
    expect([await warningsFor(['/']), infos]).toEqual([[expect.stringMatching(csp)], [expect.stringContaining('cannot tell')]])

    routes({ '../entry-server.ts': entry(`middleware: [gate], config: { middleware: [${policy}] }`) })
    expect(await warningsFor(['/'])).toEqual([expect.stringContaining('middleware in src/entry-server.ts'), expect.stringMatching(csp)])
  })

  it('is silent without a gate, without a written page, and without a routes directory', async () => {
    routes({ 'index.tsx': PAGE, 'team/_layout.tsx': LAYOUT + MIDDLEWARE, 'team/index.tsx': PAGE })
    expect(await warningFor(['/'])).toBe('')
    expect(await warningFor([])).toBe('')
    rmSync(dir, { recursive: true })
    expect(await warningFor(['/'])).toBe('')
  })
})

describe('`export *` in a route file', () => {
  const warningsOf = async (files: Record<string, string>): Promise<string[]> => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    routes(files)
    await scanRouteFilesWithExports(dir, 'ssr')

    return warn.mock.calls.map(String)
  }

  it('hides route exports: the warning has the line to write', async () => {
    const warnings = await warningsOf({
      '../auth.ts': `${MIDDLEWARE}export const helper = 1\nexport * from './more.js'\n`,
      '../more.ts': `${GUARD}export * from './auth'\n`,
      'team/_layout.tsx': `${LAYOUT}export * from '../../auth'\n`,
    })
    expect(warnings).toEqual([expect.stringContaining('Route file "team/_layout.tsx"')])
    expect(warnings[0]).toContain("export { middleware, guard } from '../../auth'")
  })

  it('names a module only Vite can find with what it may hide', async () => {
    const warnings = await warningsOf({ 'index.tsx': `${PAGE}export * from '~/auth'\n` })
    expect(warnings).toEqual([expect.stringMatching(/If '~\/auth' exports a middleware.*export { middleware } from '~\/auth'/)])
  })

  it('is fine for a module without route exports, or when the file names them itself', async () => {
    const warnings = await warningsOf({
      '../auth.ts': MIDDLEWARE,
      '../types.ts': 'export const size = 1\n',
      'index.tsx': `${PAGE}export * from '../types'\nexport type * from '../auth'\n`,
      'team.tsx': `${PAGE}export * from '../auth'\nexport { middleware } from '../auth'\n`,
    })
    expect(warnings).toEqual([])
  })
})
