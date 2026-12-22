/**
 * Real-build regression: every route whose RESOLVED render mode is static
 * prerenders, however that mode was reached — inferred by `mode: 'auto'`,
 * set by a `routeRules` glob, or declared in the file.
 *
 * The hybrid pass (app mode 'ssr'/'isr') used to be gated by a scan for a
 * literal `export const renderMode = 'ssg' | 'spa'` in some route file. An
 * app whose static routes were inferred (`mode: 'auto'`) or rule-declared
 * had no such literal, so the gate skipped the pass: the build's mode
 * table printed `○ ssg` for those routes while dist/ held no HTML for them
 * and they fell back to SSR at runtime. Separately, `applyModeInference`
 * stamped the inferred mode on every undeclared page as if the FILE had
 * declared it, so it beat a `routeRules` entry the mode table honoured.
 *
 * Runs actual `vite build`s of `fixture-auto-mode` with the zero plugin
 * built inline from src (`configFile: false`), so the code under test is
 * the current source.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { testCacheDir } from '../vite-test-cache'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { zeroPlugin, type ZeroUserConfig } from '../../vite-plugin'

const FIXTURE = resolve(import.meta.dirname, 'fixture-auto-mode')
const DIST = join(FIXTURE, 'dist')

async function buildFixture(zeroConfig: ZeroUserConfig): Promise<void> {
  // `mode: 'auto'` resolves the app pipeline from `<cwd>/src/routes` at
  // plugin-factory time, so the fixture has to be the cwd while the plugin
  // array is built (vitest workers cannot `process.chdir`).
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(FIXTURE)
  let plugins: ReturnType<typeof zeroPlugin>
  try {
    plugins = zeroPlugin(zeroConfig)
  } finally {
    cwd.mockRestore()
  }
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins,
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist', emptyOutDir: true },
  })
}

const NOT_PRERENDERED = '(no prerendered HTML for this URL)'

/** The prerendered page for a URL, or {@link NOT_PRERENDERED}. */
function prerendered(urlPath: string): string {
  const file = join(DIST, 'client', ...urlPath.split('/').filter(Boolean), 'index.html')
  return existsSync(file) ? readFileSync(file, 'utf-8') : NOT_PRERENDERED
}

function ssgManifest(): string[] {
  const file = join(DIST, 'client', '_pyreon-ssg-paths.json')
  if (!existsSync(file)) return []
  return (JSON.parse(readFileSync(file, 'utf-8')) as { paths: string[] }).paths
}

/**
 * The staged production SSR template must be the CLIENT SHELL. A hybrid
 * build that prerenders `/` writes that page to `dist/index.html` before the
 * SSR post-step runs; the post-step used to copy the file as it was then, so
 * `template.html` became the rendered home page (no `<!--pyreon-app-->`) and
 * the server threw at boot: `[Pyreon] Template must contain <!--pyreon-app-->
 * placeholder`. Booting the built handler and rendering an SSR route is the
 * end-to-end form of that check.
 */
async function expectServerBootsWithShellTemplate(): Promise<void> {
  const template = readFileSync(join(DIST, 'server', 'template.html'), 'utf-8')
  expect(template).toContain('<!--pyreon-app-->')
  expect(template).not.toContain('AUTO_INFERRED_SSG_HOME')

  // The built entry runs in its own Node process, as it does in production
  // (importing it here would load a second copy of the runtime). Before the
  // fix, importing it threw the placeholder error and the process exited 1.
  const script = join(DIST, 'boot-probe.mjs')
  writeFileSync(
    script,
    `const { default: handler } = await import(${JSON.stringify(
      pathToFileURL(join(DIST, 'server', 'entry-server.js')).href,
    )})
const res = await handler(new Request('http://localhost/posts'))
process.stdout.write(JSON.stringify({ status: res.status, body: await res.text() }))
`,
  )
  const run = spawnSync(process.execPath.includes('bun') ? 'node' : process.execPath, [script], {
    cwd: FIXTURE,
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf-8',
  })
  expect(run.stderr).not.toContain('Template must contain')
  expect(run.status).toBe(0)
  const result = JSON.parse(run.stdout) as { status: number; body: string }
  expect(result.status).toBe(200)
  expect(result.body).toContain('AUTO_INFERRED_SSR_POSTS')
}

beforeEach(async () => {
  await rm(DIST, { recursive: true, force: true })
  // The mode table and the "mode: 'auto' → 'ssr'" banner are noise here.
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await rm(DIST, { recursive: true, force: true })
  await rm(join(FIXTURE, '__pyreon-zero-ssr-entry.js'), { force: true })
  await rm(join(FIXTURE, '__pyreon-zero-ssg-entry.js'), { force: true })
})

describe('hybrid prerender follows the resolved per-route mode', () => {
  it("mode 'auto': inferred-ssg routes prerender, inferred-ssr routes do not, routeRules beat inference", async () => {
    await buildFixture({ mode: 'auto', routeRules: { '/ruled': { renderMode: 'ssg' } }, ssg: { speculationRules: 'prefetch' } })

    // `ssg.speculationRules` lists the page's links to PRERENDERED pages only:
    // `/posts` is server-rendered, so speculating it would make the server
    // run its loader for a page nobody opened.
    expect(prerendered('/')).toContain(
      '<script type="speculationrules">{"prefetch":[{"source":"list","urls":["/blog/hello","/ruled"],"eagerness":"moderate"}]}</script>',
    )

    // A loader exists, so the app pipeline is the server one.
    expect(existsSync(join(DIST, 'server', 'entry-server.js'))).toBe(true)

    // No loader → inferred 'ssg' → prerendered with its content.
    expect(prerendered('/')).toContain('AUTO_INFERRED_SSG_HOME')
    // getStaticPaths wins over the loader → inferred 'ssg' → prerendered.
    expect(prerendered('/blog/hello')).toContain('AUTO_INFERRED_SSG_POST')
    // A routeRules entry outranks inference (file > rule > inferred).
    expect(prerendered('/ruled')).toContain('RULE_DECLARED_SSG')
    // Loader → inferred 'ssr' → served by the server, not prerendered.
    expect(prerendered('/posts')).toBe(NOT_PRERENDERED)
    // Middleware on the layout above the page → inferred 'ssr'.
    expect(prerendered('/members')).toBe(NOT_PRERENDERED)

    // The runtime serves static-first from this manifest.
    expect(ssgManifest().sort()).toEqual(['/', '/blog/hello', '/ruled'])

    // The prerendered `/` did not become the server's template.
    await expectServerBootsWithShellTemplate()
  }, 180_000)

  it("mode 'ssr': a prerendered '/' leaves the server template as the client shell", async () => {
    await buildFixture({ mode: 'ssr', routeRules: { '/': { renderMode: 'ssg' } } })

    expect(prerendered('/')).toContain('AUTO_INFERRED_SSG_HOME')
    expect(ssgManifest()).toEqual(['/'])
    await expectServerBootsWithShellTemplate()
  }, 180_000)

  it("mode 'ssr': a routeRules 'ssg' entry prerenders with no renderMode export anywhere", async () => {
    // Runs AFTER the 'auto' build in the same process on purpose: the SSG
    // pass imports the freshly built renderer, and an import keyed only on
    // its path returned the previous build's module (every route stamped
    // by the 'auto' build) — the manifest then listed '/' and
    // '/blog/hello' too.
    await buildFixture({ mode: 'ssr', routeRules: { '/ruled': { renderMode: 'ssg' } } })

    expect(prerendered('/ruled')).toContain('RULE_DECLARED_SSG')
    expect(prerendered('/posts')).toBe(NOT_PRERENDERED)
    expect(ssgManifest()).toEqual(['/ruled'])
  }, 180_000)

  it("a declared 'ssg' page under a layout with middleware prerenders, and the build says so", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await buildFixture({ mode: 'ssr', routeRules: { '/members': { renderMode: 'ssg' } } })

    // The declaration wins over what the layout implies.
    expect(prerendered('/members')).toContain('MEMBERS_PAGE')
    const warnings = warn.mock.calls.map(String).filter((text) => text.includes('Middleware does not run'))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('/members (members/index.ts): middleware in members/_layout.ts')
  }, 180_000)

  it('a page an <ErrorBoundary> showed its fallback in is not prerendered; the build records why (#5185)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await buildFixture({ mode: 'ssr', routeRules: { '/degraded': { renderMode: 'ssg' }, '/ruled': { renderMode: 'ssg' } } })

    // Before boundaries worked on the server the throw failed this path; a
    // fallback page must not be written in its place.
    expect(prerendered('/degraded')).toBe(NOT_PRERENDERED)
    expect(prerendered('/ruled')).toContain('RULE_DECLARED_SSG')
    expect(ssgManifest()).toEqual(['/ruled'])
    const errorsFile = [join(DIST, 'client', '_pyreon-ssg-errors.json'), join(DIST, '_pyreon-ssg-errors.json')].find((f) => existsSync(f))
    expect(errorsFile).toBeDefined()
    const errors = readFileSync(errorsFile as string, 'utf-8')
    expect(errors).toContain('/degraded')
    expect(errors).toContain('rendered its fallback')
  }, 180_000)
})
