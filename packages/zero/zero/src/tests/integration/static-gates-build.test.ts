/**
 * Real builds: the build stops at a page the prerender wrote that has
 * middleware, and the warning about guards names the pages it wrote, and only
 * those. The texts and the grouping are covered in
 * `../auto-mode-layout-chain.test.ts`.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger, type Plugin } from 'vite'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { seoPlugin } from '../../seo'
import { zeroPlugin, type ZeroUserConfig } from '../../vite-plugin'
import { startRunner } from '../runner-harness'
import { testCacheDir } from '../vite-test-cache'

const BUILD_MS = 180_000

const page = (text: string) => `import { h } from '@pyreon/core'\nexport default () => h('h1', null, '${text}')\n`

const LAYOUT = `import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
export function layout() { return h('section', null, h(RouterView, null)) }
`

const MIDDLEWARE = "export const middleware = () => new Response('no', { status: 401 })\n"
const STATIC = "export const renderMode = 'ssg'\n"
const LOADER = 'export const loader = async () => 1\n'

const made: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** Build an app with these files in `src/`. */
async function buildApp(config: ZeroUserConfig, files: Record<string, string>, more: Plugin[] = []) {
  const root = resolve(import.meta.dirname, `.tmp-fixture-static-gates-${made.length}`)
  made.push(root)
  mkdirSync(root, { recursive: true })
  cpSync(resolve(import.meta.dirname, 'fixture-auto-mode/index.html'), join(root, 'index.html'))
  for (const [name, source] of Object.entries({ 'entry-client.ts': 'export {}\n', ...files })) {
    const file = join(root, 'src', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  // `mode: 'auto'` reads `<cwd>/src/routes` while the plugin array is built.
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
  let plugins: Plugin[]
  try {
    plugins = [pyreon(), ...zeroPlugin(config), ...more]
  } finally {
    cwd.mockRestore()
  }
  const infos: string[] = []
  const logger = createLogger('silent')
  logger.info = (text) => void infos.push(text)
  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    customLogger: logger,
    plugins,
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist', emptyOutDir: true },
  })
  const warnings = warn.mock.calls.map(String)

  return {
    root,
    /** The prerendered page, or `undefined`. */
    html: (path: string) =>
      [join(root, 'dist/client'), join(root, 'dist')]
        .map((dir) => join(dir, path.slice(1), 'index.html'))
        .filter((file) => existsSync(file))
        .map((file) => readFileSync(file, 'utf-8'))[0],
    warnings,
    /** The lines of the build output that contain `text`. */
    said: (text: string) => infos.filter((line) => line.includes(text)),
    /** Whether the build said that it cannot tell which middleware the app has. */
    cannotTell: infos.filter((text) => text.includes('The build cannot tell from src/entry-server.ts which middleware')).length,
    /** The lines of the warning that name pages. */
    gates: warnings
      .filter((text) => text.includes('Code that decides per request'))
      .flatMap((text) => text.split('\n').filter((line) => /^ {4}• (?:\/|every)/.test(line)))
      .map((line) => line.slice(6)),
  }
}

const TEAM = {
  'routes/index.tsx': page('HOME'),
  'routes/team/_layout.tsx': LAYOUT + MIDDLEWARE,
  'routes/team/index.tsx': page('TEAM') + STATIC,
}

it.each(['node', 'bun', 'vercel', 'cloudflare', 'netlify', 'deno', 'static'] as const)('%s: a prerendered page with middleware stops the build, until the app says what it is', async (adapter) => {
  // Without a server every page is a file, and a page cannot ask for one.
  const config = { mode: adapter === 'static' ? 'ssg' : 'ssr', adapter } satisfies ZeroUserConfig
  const line = '• /team (team/index.tsx): middleware in team/_layout.tsx'
  await expect(buildApp(config, TEAM)).rejects.toThrow(line)

  const named = await buildApp({ ...config, ssg: { withoutMiddleware: ['/team'] } }, TEAM)
  expect(named.html('/team')).toContain('TEAM')
  if (adapter !== 'static') {
    const rendered = await buildApp(config, { ...TEAM, 'routes/team/index.tsx': `${page('TEAM')}export const renderMode = 'ssr'\n` })
    expect(rendered.html('/team')).toBeUndefined()
  }

  // A page that comes later is asked again.
  const later = buildApp({ ...config, ssg: { withoutMiddleware: ['/team'] } }, { ...TEAM, 'routes/team/plans.tsx': page('PLANS') + STATIC })
  await expect(later).rejects.toThrow('• /team/plans (team/plans.tsx): middleware in team/_layout.tsx')
}, BUILD_MS)

it("mode 'auto': written pages under middleware or a guard, however they became static", async () => {
  const app = await buildApp(
    { mode: 'auto', ssg: { withoutMiddleware: ['/team'] } },
    {
      'auth.ts': MIDDLEWARE,
      'routes/index.tsx': page('HOME'),
      'routes/live.tsx': page('LIVE') + LOADER,
      // Static through a value only the build knows.
      'routes/team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'routes/team/index.tsx': `${page('TEAM')}const mode = 'ssg'\nexport const renderMode = mode\n`,
      // Declared static, but no page is written without getStaticPaths.
      'routes/team/[id].tsx': page('MEMBER') + STATIC,
      // The three answers of a guard.
      'routes/away/_layout.tsx': `${LAYOUT}export const guard = () => '/'\n`,
      'routes/away/index.tsx': page('AWAY') + STATIC,
      'routes/closed/_layout.tsx': `${LAYOUT}export const guard = () => false\n`,
      'routes/closed/index.tsx': page('CLOSED') + STATIC,
      'routes/open.tsx': `${page('OPEN')}${STATIC}export const guard = () => true\n`,
      // Nothing declared: middleware in the layout makes the page 'ssr'.
      'routes/gated/_layout.tsx': LAYOUT + MIDDLEWARE,
      'routes/gated/index.tsx': page('GATED'),
      // The scan does not see this middleware, and says so.
      'routes/star/_layout.tsx': `${LAYOUT}export * from '../../auth'\n`,
      'routes/star/index.tsx': page('STAR'),
    },
  )

  expect(app.html('/team')).toContain('TEAM')
  expect(app.html('/open')).toContain('OPEN')
  // The server asks the guard for each request, so no file answers for it.
  expect([app.html('/away'), app.html('/closed')]).toEqual([undefined, undefined])
  expect(app.said('did not let the page through')).toEqual([expect.stringMatching(/Not prerendered.*: \/away, \/closed\. The server asks it again/)])
  expect(app.html('/gated')).toBeUndefined()
  expect(app.gates).toEqual(['/open (open.tsx): guard in open.tsx'])
  expect(app.warnings.filter((text) => text.includes("export { middleware } from '../../auth'"))).toHaveLength(1)
}, BUILD_MS)

it('without a server, a page that its guard did not let through is a file whose guard runs in the browser', async () => {
  const guard = (answer: string) => `export const guard = () => (typeof localStorage === 'undefined' ? ${answer} : true)\n`
  const layout = LAYOUT.replace("'section', null, ", "'section', null, 'LAYOUT', ")
  const app = await buildApp(
    { mode: 'ssg' },
    {
      'routes/index.tsx': page('HOME'),
      'routes/closed/_layout.tsx': layout + guard('false'),
      'routes/closed/index.tsx': `${page('CLOSED')}export const loader = async () => 'CLOSED DATA'\n`,
      'routes/away/_layout.tsx': layout + guard("'/'"),
      'routes/away/index.tsx': page('AWAY'),
      'routes/open.tsx': page('OPEN') + guard('true'),
      'routes/moved.tsx': `import { redirect } from '@pyreon/router'\n${page('MOVED')}${guard('true')}export const loader = async () => redirect('/open')\n`,
      // No app starts on it, so nobody could ask the guard again.
      'routes/islands.tsx': `${page('ISLANDS')}export const hydrate = 'islands'\n${guard('false')}`,
    },
    [seoPlugin({ sitemap: { origin: 'https://shop.example', useSsgPaths: true } })],
  )

  for (const path of ['/closed', '/away']) {
    const html = app.html(path)
    expect(html).toMatch(/<meta name="robots" content="noindex/)
    expect(html).toContain('<script type="module"')
    expect(html).not.toMatch(/CLOSED|AWAY|LAYOUT|__PYREON_LOADER_DATA__/)
  }
  expect(app.html('/open')).toContain('OPEN')
  expect([app.html('/moved'), app.html('/islands')]).toEqual([undefined, undefined])

  const redirects = readFileSync(join(app.root, 'dist/_redirects'), 'utf-8')
  expect(redirects).toContain('/moved')
  expect(redirects).not.toContain('/away')
  const sitemap = readFileSync(join(app.root, 'dist/sitemap.xml'), 'utf-8')
  expect(sitemap).toContain('/open<')
  expect(sitemap).not.toMatch(/closed|away|islands/)

  expect(app.said('did not let the page through')).toEqual([
    expect.stringMatching(/Rendered in the browser.*: \/away, \/closed\./),
    expect.stringMatching(/Not prerendered.*: \/islands\. An islands-only page/),
  ])
  expect([...app.gates].sort()).toEqual(['/moved (moved.tsx): guard in moved.tsx', '/open (open.tsx): guard in open.tsx'])
}, BUILD_MS)

it('app-wide middleware of the server entry: every written page, in every locale, but those the app names', async () => {
  const app = await buildApp(
    { mode: 'auto', i18n: { locales: ['en', 'de'], defaultLocale: 'en' }, ssg: { withoutMiddleware: ['/team'] } },
    {
      'entry-server.ts': `import { createServer } from '@pyreon/zero/server'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
const gate = () => new Response('no', { status: 401 })
export default createServer({ routes, routeMiddleware, middleware: [gate] })
`,
      'routes/index.tsx': page('HOME'),
      'routes/live.tsx': page('LIVE') + LOADER,
      'routes/team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'routes/team/index.tsx': page('TEAM') + STATIC,
    },
  )

  expect(app.html('/de/team')).toContain('TEAM')
  expect(app.html('/live')).toBeUndefined()
  expect(app.gates).toEqual([expect.stringMatching(/^every prerendered page \((?:\/, \/de|\/de, \/)\): middleware in src\/entry-server\.ts$/)])
  expect(app.cannotTell).toBe(0)
}, BUILD_MS)

it('a prerendered page is a file: the built server sends it without the policy of cspMiddleware, and the build says so', async () => {
  const app = await buildApp(
    { mode: 'auto', adapter: 'node' },
    {
      'entry-server.ts': `import { securityHeaders } from '@pyreon/zero/cache'
import { cspMiddleware } from '@pyreon/zero/csp'
import { createServer } from '@pyreon/zero/server'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
const middleware = [securityHeaders(), cspMiddleware({ directives: { defaultSrc: ["'self'"] } })]
export default createServer({ routes, routeMiddleware, middleware })
`,
      'routes/index.tsx': page('HOME'),
      'routes/live.tsx': page('LIVE') + LOADER,
    },
  )
  expect(app.gates).toEqual([])
  // The list has a name, so it may have been changed.
  expect(app.cannotTell).toBe(1)
  expect(app.warnings.filter((text) => text.includes('`cspMiddleware` in src/entry-server.ts does not run'))).toHaveLength(1)

  const runner = await startRunner('node', [join(app.root, 'dist/index.js')])
  try {
    const answers = await Promise.all(
      ['/', '/live'].map(async (path) => {
        const res = await fetch(`http://127.0.0.1:${runner.port}${path}`)

        return [res.status, /HOME|LIVE/.exec(await res.text())?.[0], res.headers.get('content-security-policy'), res.headers.get('x-frame-options')]
      }),
    )
    expect(answers).toEqual([
      // The defaults of `zero({ security })`, which files have too.
      [200, 'HOME', "object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'", 'DENY'],
      [200, 'LIVE', "default-src 'self'", 'DENY'],
    ])
  } finally {
    await runner.stop()
  }
}, BUILD_MS)

it("mode 'ssg' with ssg.paths: only the listed pages", async () => {
  const app = (paths: string[]) => buildApp({ mode: 'ssg', ssg: { paths } }, { ...TEAM, 'routes/team/other.tsx': page('OTHER') })
  await expect(app(['/', '/team'])).rejects.toThrow(/^(?=[\s\S]*• \/team \(team\/index\.tsx\))(?![\s\S]*other\.tsx)/)

  const home = await app(['/'])
  expect(home.html('/')).toContain('HOME')
  expect(home.gates).toEqual([])
}, BUILD_MS)

it('a slash at the end of a listed address asks for the same page', async () => {
  // Both spellings are the page `team/index.tsx`, not `[...slug].tsx`.
  const files = {
    'routes/index.tsx': page('HOME'),
    'routes/docs/[...slug].tsx': page('ANY') + STATIC,
    'routes/docs/live.tsx': `${page('LIVE')}export const renderMode = 'ssr'\n`,
    'routes/docs/team/_layout.tsx': LAYOUT + MIDDLEWARE,
    'routes/docs/team/index.tsx': page('TEAM') + STATIC,
  }
  const config = (paths: string[]) => ({ mode: 'ssr', adapter: 'node', ssg: { paths } }) satisfies ZeroUserConfig
  for (const path of ['/docs/team', '/docs/team/']) {
    await expect(buildApp(config([path]), files), path).rejects.toThrow('• /docs/team (docs/team/index.tsx): middleware in docs/team/_layout.tsx')
  }

  const app = await buildApp(config(['/docs/a', '/docs/a/', '/docs/live/']), files)
  expect(app.html('/docs/a')).toContain('ANY')
  // This page asks for a server.
  expect(app.html('/docs/live')).toBeUndefined()
}, BUILD_MS)

it('an address with a _layout and no page stops the build when the layout has middleware', async () => {
  const files = { 'routes/index.tsx': page('HOME'), 'routes/dash/_layout.tsx': LAYOUT + MIDDLEWARE, 'routes/dash/[id].tsx': page('ONE') }
  const config = { mode: 'ssg', ssg: { paths: ['/', '/dash'] } } satisfies ZeroUserConfig
  await expect(buildApp(config, files)).rejects.toThrow(/no page of their own[^]*• \/dash: middleware in dash\/_layout\.tsx[^]*Add the page \(dash\/index\.tsx\)/)
}, BUILD_MS)
