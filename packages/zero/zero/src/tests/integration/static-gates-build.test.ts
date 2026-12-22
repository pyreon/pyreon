/**
 * Real builds: the warning about middleware and guards names the pages the
 * prerender wrote, and only those. The texts and the grouping are covered in
 * `../auto-mode-layout-chain.test.ts`.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger, type Plugin } from 'vite'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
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
async function buildApp(config: ZeroUserConfig, files: Record<string, string>) {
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
    plugins = [pyreon(), ...zeroPlugin(config)]
  } finally {
    cwd.mockRestore()
  }
  const infos: string[] = []
  const logger = createLogger('error')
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
    /** Whether the build said that it cannot tell which middleware the app has. */
    cannotTell: infos.filter((text) => text.includes('The build cannot tell from src/entry-server.ts which middleware')).length,
    /** The lines of the warning that name pages. */
    gates: warnings
      .filter((text) => text.includes('Code that decides per request'))
      .flatMap((text) => text.split('\n').filter((line) => /^ {4}• (?:\/|every)/.test(line)))
      .map((line) => line.slice(6)),
  }
}

it("mode 'auto': written pages under middleware or a guard, however they became static", async () => {
  const app = await buildApp(
    { mode: 'auto' },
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
      // Nothing declared: middleware in either layout file makes the page 'ssr'.
      'routes/both/_layout.ts': LAYOUT + MIDDLEWARE,
      'routes/both/_layout.tsx': LAYOUT,
      'routes/both/index.tsx': page('BOTH'),
      // The scan does not see this middleware, and says so.
      'routes/star/_layout.tsx': `${LAYOUT}export * from '../../auth'\n`,
      'routes/star/index.tsx': page('STAR'),
    },
  )

  expect(app.html('/team')).toContain('TEAM')
  expect(app.html('/open')).toContain('OPEN')
  expect(app.html('/away')).toBeUndefined()
  expect(app.html('/closed')).not.toContain('CLOSED')
  expect(app.html('/both')).toBeUndefined()
  expect([...app.gates].sort()).toEqual([
    '/away (away/index.tsx): guard in away/_layout.tsx',
    '/closed (closed/index.tsx): guard in closed/_layout.tsx',
    '/open (open.tsx): guard in open.tsx',
    '/team (team/index.tsx): middleware in team/_layout.tsx',
  ])
  expect(app.warnings.filter((text) => text.includes("export { middleware } from '../../auth'"))).toHaveLength(1)
}, BUILD_MS)

it('app-wide middleware of the server entry: every written page, in every locale', async () => {
  const app = await buildApp(
    { mode: 'auto', i18n: { locales: ['en', 'de'], defaultLocale: 'en' } },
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
  expect(app.gates).toHaveLength(2)
  expect(app.cannotTell).toBe(0)
  const [team, every] = app.gates.map((line) => line.split(/[ ,():]+/))
  expect(team?.slice(0, 2).sort()).toEqual(['/de/team', '/team'])
  expect(every?.filter((word) => word.startsWith('/')).sort()).toEqual(['/', '/de', '/de/team', '/team'])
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
      [200, 'HOME', null, null],
      [200, 'LIVE', "default-src 'self'", 'DENY'],
    ])
  } finally {
    await runner.stop()
  }
}, BUILD_MS)

it("mode 'ssg' with ssg.paths: only the listed pages", async () => {
  const app = await buildApp(
    { mode: 'ssg', ssg: { paths: ['/', '/team'] } },
    {
      'routes/index.tsx': page('HOME'),
      'routes/team/_layout.tsx': LAYOUT + MIDDLEWARE,
      'routes/team/index.tsx': page('TEAM'),
      'routes/team/other.tsx': page('OTHER'),
    },
  )

  expect(app.html('/team')).toContain('TEAM')
  expect(app.gates).toEqual(['/team (team/index.tsx): middleware in team/_layout.tsx'])
}, BUILD_MS)

it.each(['spa', 'ssg', 'ssr', 'isr', 'auto'] as const)("mode '%s': two layout files in one directory are named once, by the build and not by the server", async (mode) => {
  vi.stubEnv('NODE_ENV', 'production')
  const layout = (name: string) => LAYOUT.replace("'section', null", `'section', { id: '${name}' }`)
  const app = await buildApp(
    { mode, adapter: 'node' },
    {
      // As in an app: the client build has the routes, too.
      'entry-client.ts': "import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\nstartClient({ routes })\n",
      'routes/index.tsx': page('HOME'),
      'routes/live.tsx': page('LIVE') + (mode === 'auto' ? LOADER : ''),
      'routes/_layout.ts': layout('ts'),
      'routes/_layout.tsx': layout('tsx'),
    },
  )
  const named = app.warnings.filter((text) => text.includes('Two _layout files'))
  expect(named).toHaveLength(1)
  // Which of the two it is depends on the order the file system lists them in.
  const [, used, other] = /"_layout\.(tsx?)" is used instead of "_layout\.(tsx?)"\. Nothing in "_layout\.\2" runs\.$/.exec(named[0] as string) ?? []
  expect([used, other].sort()).toEqual(['ts', 'tsx'])
  if (mode === 'spa' || mode === 'ssg') return
  const runner = await startRunner('node', [join(app.root, 'dist/index.js')])
  try {
    const html = await (await fetch(`http://127.0.0.1:${runner.port}/live`)).text()
    expect(html).toContain('LIVE')
    expect(html).toContain(`id="${used}"`)
    expect(html).not.toContain(`id="${other}"`)
    expect(runner.log()).not.toContain('_layout')
  } finally {
    await runner.stop()
  }
}, BUILD_MS)
