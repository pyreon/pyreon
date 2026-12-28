/**
 * `__ZERO_HYDRATE__` — `false` compiles hydration out of an app that is SPA
 * everywhere (measured −6.6 KB gz, −10.6% of kanban's initial JS). A wrong
 * `false` would drop code a server-rendered page needs, so every doubt must
 * answer `true`.
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createLogger, resolveConfig } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { allPagesIslandsOnly, clientFlagsPlugin, isSpaEverywhere, mayDeclareIslandsOnly, mayDeclareServerIslands, mayStorePages, mayUseSessions } from '../client-flags-plugin'
import type { ZeroConfig } from '../types'

const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'zero-client-flags-'))
  dirs.push(root)
  for (const [rel, src] of Object.entries(files)) {
    const full = join(root, 'src/routes', rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, src)
  }

  return root
}

const PAGE = 'export default function P() { return null }\n'

describe('isSpaEverywhere', () => {
  it('is true for an spa app whose routes declare no mode', () => {
    const root = project({ 'index.tsx': PAGE, 'board/[id].tsx': PAGE })
    expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(true)
  })

  it('is false for any server mode', () => {
    const root = project({ 'index.tsx': PAGE })
    for (const mode of ['ssr', 'ssg', 'isr', 'auto']) {
      expect(isSpaEverywhere({}, mode, join(root, 'src/routes'))).toBe(false)
    }
  })

  it('is false when a route file mentions renderMode', () => {
    const root = project({ 'index.tsx': PAGE, 'blog.tsx': `export const renderMode = 'ssg'\n${PAGE}` })
    expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(false)
  })

  it('is false when a routeRule declares a non-spa mode', () => {
    const root = project({ 'index.tsx': PAGE })
    expect(
      isSpaEverywhere({ routeRules: { '/blog/**': { renderMode: 'ssg' } } }, 'spa', join(root, 'src/routes')),
    ).toBe(false)
  })
  it('is true when the app has no routes directory at all', () => {
    const root = project({})
    expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(true)
  })

  it('is false for a symlink, whose target it cannot see without a second stat', () => {
    const root = project({ 'index.tsx': PAGE })
    const outside = join(root, 'outside.tsx')
    writeFileSync(outside, `export const renderMode = 'ssr'\n${PAGE}`)
    symlinkSync(outside, join(root, 'src/routes/linked.tsx'))
    expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is false when a nested directory cannot be read',
    () => {
      const root = project({ 'index.tsx': PAGE, 'locked/page.tsx': PAGE })
      const locked = join(root, 'src/routes/locked')
      chmodSync(locked, 0o000)
      try {
        expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(false)
      } finally {
        chmodSync(locked, 0o755)
      }
    },
  )
})

describe('isSpaEverywhere — edge inputs', () => {
  it('is true when routeRules only restate spa (or set no mode) and the routes dir is absent', () => {
    expect(
      isSpaEverywhere(
        { routeRules: { '/a/**': { renderMode: 'spa' }, '/b/**': {} } },
        'spa',
        join(tmpdir(), 'zero-client-flags-does-not-exist'),
      ),
    ).toBe(true)
  })

  it('ignores non-script files that mention renderMode', () => {
    const root = project({ 'index.tsx': PAGE, 'notes.md': 'renderMode is documented here' })
    expect(isSpaEverywhere({}, 'spa', join(root, 'src/routes'))).toBe(true)
  })
})

describe('clientFlagsPlugin', () => {
  type ConfigHook = (c: object, e: { command: string; mode: string; isSsrBuild?: boolean }) => Promise<{ define?: Record<string, string>; build?: unknown } | undefined>

  it('defines __ZERO_HYDRATE__ false for an spa-everywhere build, true otherwise', async () => {
    const root = project({ 'index.tsx': PAGE })
    const spa = clientFlagsPlugin({}, 'spa').config as unknown as ConfigHook
    expect((await spa({ root }, { command: 'build', mode: 'production' }))?.define?.__ZERO_HYDRATE__).toBe('false')
    const ssr = clientFlagsPlugin({}, 'ssr').config as unknown as ConfigHook
    expect((await ssr({ root }, { command: 'build', mode: 'production' }))?.define?.__ZERO_HYDRATE__).toBe('true')
  })

  it('never defines it in dev', async () => {
    const root = project({ 'index.tsx': PAGE })
    const spa = clientFlagsPlugin({}, 'spa').config as unknown as ConfigHook
    expect(await spa({ root }, { command: 'serve', mode: 'development' })).toBeUndefined()
  })

  it('falls back to process.cwd() when the vite config has no root', async () => {
    const root = project({ 'index.tsx': PAGE })
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
    try {
      const spa = clientFlagsPlugin({}, 'spa').config as unknown as ConfigHook
      expect((await spa({}, { command: 'build', mode: 'production' }))?.define?.__ZERO_HYDRATE__).toBe('false')
      expect(cwd).toHaveBeenCalled()
    } finally {
      cwd.mockRestore()
    }
  })
})

/**
 * `__ZERO_STORED_PAGES__` — `false` compiles the hydration of a stored page out
 * of `startClient`. A wrong `false` costs such a page its markup, a wrong
 * `true` only bytes, so every doubt answers `true`.
 */
describe('mayStorePages', () => {
  const LOADER = `export const loader = () => 1\n${PAGE}`

  it('is false for an ssr or spa app that names no stored page', async () => {
    const root = project({ 'index.tsx': PAGE, 'live.tsx': `export const renderMode = 'ssr'\n${PAGE}`, '../api.ts': 'export const x = 1\n' })
    expect(await mayStorePages({}, 'ssr', root)).toBe(false)
    expect(await mayStorePages({ routeRules: { '/a/**': { renderMode: 'spa' }, '/b': {} } }, 'ssr', root)).toBe(false)
    expect(await mayStorePages({}, 'spa', root)).toBe(false)
  })

  it.each(['isr', 'ssg'] as const)('is true for %s: the app, a page, a layout, a rule', async (mode) => {
    const plain = project({ 'index.tsx': PAGE })
    expect(await mayStorePages({}, mode, plain)).toBe(true)
    expect(await mayStorePages({}, 'ssr', project({ 'a/[id].tsx': `export const renderMode = '${mode}'\n${PAGE}` }))).toBe(true)
    const layout = `export const renderMode = '${mode}'\nexport function layout() { return null }\n`
    expect(await mayStorePages({}, 'ssr', project({ 'a/_layout.tsx': layout, 'a/index.tsx': PAGE }))).toBe(true)
    // A rule for one path of a dynamic route matches no route pattern.
    expect(await mayStorePages({ routeRules: { '/a/first': { renderMode: mode } } }, 'ssr', project({ 'a/[id].tsx': PAGE }))).toBe(true)
  })

  it("asks the inference in mode 'auto'", async () => {
    expect(await mayStorePages({ _autoMode: true }, 'ssr', project({ 'index.tsx': PAGE, 'live.tsx': LOADER }))).toBe(true)
    expect(await mayStorePages({ _autoMode: true }, 'ssr', project({ 'live.tsx': LOADER }))).toBe(false)
  })

  it('is true for a computed mode, a server wrapped in a page cache, and routes it cannot read', async () => {
    const computed = project({ 'index.tsx': `import { MODE } from '../mode'\nexport const renderMode = MODE\n${PAGE}` })
    expect(await mayStorePages({}, 'ssr', computed)).toBe(true)
    const wrapped = project({ 'index.tsx': PAGE, '../entry-server.ts': `import { createISRHandler } from '@pyreon/zero/server'\n` })
    expect(await mayStorePages({}, 'ssr', wrapped)).toBe(true)
    const broken = project({ '../other.ts': 'export {}\n' })
    writeFileSync(join(broken, 'src/routes'), 'not a directory')
    expect(await mayStorePages({}, 'ssr', broken)).toBe(true)
  })

  it('the plugin defines it per build', async () => {
    type ConfigHook = (c: object, e: { command: string; mode: string }) => Promise<{ define?: Record<string, string> } | undefined>
    const root = project({ 'index.tsx': PAGE })
    for (const [mode, value] of [['ssr', 'false'], ['isr', 'true']] as const) {
      const hook = clientFlagsPlugin({}, mode).config as unknown as ConfigHook
      expect((await hook({ root }, { command: 'build', mode: 'production' }))?.define?.__ZERO_STORED_PAGES__).toBe(value)
    }
  })
})

/**
 * `__ZERO_ISLANDS_ONLY__` (#4371) — `false` compiles the islands-only page
 * support out of `startClient`. A wrong `false` would leave a marked page
 * hydrated as an app with no loader data, so every doubt answers `true`.
 */
describe('mayDeclareIslandsOnly', () => {
  it('is false when no route exports hydrate, even when islands mention it', () => {
    const root = project({
      'index.tsx': PAGE,
      'demo.tsx': `${PAGE}const C = island(() => import('./C'), { name: 'C', hydrate: 'load' })\n`,
    })
    expect(mayDeclareIslandsOnly(join(root, 'src/routes'))).toBe(false)
  })

  it('is true for a page or a layout that exports hydrate, at any depth', () => {
    expect(mayDeclareIslandsOnly(join(project({ 'a/b/page.tsx': `${PAGE}export const hydrate = 'islands'\n` }), 'src/routes'))).toBe(true)
    expect(
      mayDeclareIslandsOnly(join(project({ '_layout.tsx': `export function layout() { return null }\nexport const hydrate = 'app'\n` }), 'src/routes')),
    ).toBe(true)
  })

  it('is false with no routes directory, true when the tree cannot be read', () => {
    const root = project({})
    expect(mayDeclareIslandsOnly(join(root, 'src/routes-missing'))).toBe(false)
    const file = join(root, 'not-a-dir')
    writeFileSync(file, '')
    expect(mayDeclareIslandsOnly(file)).toBe(true)
  })

  it('a symlink answers true (its target is not read)', () => {
    const root = project({ 'index.tsx': PAGE })
    symlinkSync(join(root, 'src/routes/index.tsx'), join(root, 'src/routes/link.tsx'))
    expect(mayDeclareIslandsOnly(join(root, 'src/routes'))).toBe(true)
  })

  it('the plugin defines it per build, never in dev', async () => {
    type ConfigHook = (c: object, e: { command: string; mode: string; isSsrBuild?: boolean }) => Promise<{ define?: Record<string, string>; build?: unknown } | undefined>
    const none = project({ 'index.tsx': PAGE })
    const some = project({ 'index.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as ConfigHook
    expect((await hook({ root: none }, { command: 'build', mode: 'production' }))?.define?.__ZERO_ISLANDS_ONLY__).toBe('false')
    expect((await hook({ root: some }, { command: 'build', mode: 'production' }))?.define?.__ZERO_ISLANDS_ONLY__).toBe('true')
    expect(await hook({ root: some }, { command: 'serve', mode: 'development' })).toBeUndefined()
  })
})

/**
 * `__ZERO_APP_PAGES__` (#4371) — `false` when EVERY page is islands-only:
 * `startClientLazy`'s app path (and the router) compiles out of the client
 * build, and the client routes module is empty. A wrong `false` would leave
 * an app page with no app, so every doubt answers `true`. With any
 * islands-only page, the client build groups the islands runtime into one
 * chunk.
 */
describe('every page islands-only', () => {
  type Hook = (c: object, e: { command: string; mode: string; isSsrBuild?: boolean }) => Promise<
    { define?: Record<string, string>; build?: { rolldownOptions?: { output?: { codeSplitting?: { groups?: { name: string; test: RegExp | ((id: string) => boolean); priority: number; includeDependenciesRecursively?: boolean }[] } } } } } | undefined
  >
  const build = { command: 'build', mode: 'production' }
  const LAYOUT = 'export function layout() { return null }\n'

  it('true when a root layout declares islands, or a rule covers every page', async () => {
    const byLayout = project({ '_layout.tsx': `${LAYOUT}export const hydrate = 'islands'\n`, 'index.tsx': PAGE, 'a/b.tsx': PAGE, '_404.tsx': PAGE })
    expect(await allPagesIslandsOnly({}, 'ssg', join(byLayout, 'src/routes'))).toBe(true)
    const byRule = project({ 'index.tsx': PAGE, 'a/b.tsx': PAGE })
    expect(await allPagesIslandsOnly({ routeRules: { '/**': { hydrate: 'islands' } } }, 'ssg', join(byRule, 'src/routes'))).toBe(true)
  })

  it('false when one page opts back to app, when a 404 is only covered by a rule, or with no pages', async () => {
    const optOut = project({ '_layout.tsx': `${LAYOUT}export const hydrate = 'islands'\n`, 'index.tsx': PAGE, 'live.tsx': `${PAGE}export const hydrate = 'app'\n` })
    expect(await allPagesIslandsOnly({}, 'ssg', join(optOut, 'src/routes'))).toBe(false)
    const notFound = project({ 'index.tsx': PAGE, '_404.tsx': PAGE })
    expect(await allPagesIslandsOnly({ routeRules: { '/**': { hydrate: 'islands' } } }, 'ssg', join(notFound, 'src/routes'))).toBe(false)
    expect(await allPagesIslandsOnly({}, 'ssg', join(project({}), 'src/routes'))).toBe(false)
  })

  it('the plugin defines __ZERO_APP_PAGES__ and groups the islands runtime in the client build only', async () => {
    const all = project({ '_layout.tsx': `${LAYOUT}export const hydrate = 'islands'\n`, 'index.tsx': PAGE })
    const some = project({ 'index.tsx': PAGE, 'docs.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const none = project({ 'index.tsx': PAGE })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    expect((await hook({ root: all }, build))?.define?.__ZERO_APP_PAGES__).toBe('false')
    expect((await hook({ root: some }, build))?.define?.__ZERO_APP_PAGES__).toBe('true')
    expect((await hook({ root: none }, build))?.define?.__ZERO_APP_PAGES__).toBe('true')
    const groups = (await hook({ root: some }, build))?.build?.rolldownOptions?.output?.codeSplitting?.groups ?? []
    const group = groups.find((g) => g.name === 'islands-runtime')
    expect(group?.test).toBeInstanceOf(RegExp)
    for (const id of [
      '/repo/packages/core/server/src/client.ts',
      '/app/node_modules/@pyreon/server/lib/client.js',
      '/repo/packages/zero/zero/src/client-islands.ts',
      '/app/node_modules/@pyreon/zero/lib/_chunks/client-islands-Ab1_c.js',
    ]) expect((group!.test as RegExp).test(id), id).toBe(true)
    expect((group!.test as RegExp).test('/repo/packages/zero/zero/src/client.ts')).toBe(false)
    expect((await hook({ root: none }, build))?.build).toBeUndefined()
    expect((await hook({ root: some }, { ...build, isSsrBuild: true }))?.build).toBeUndefined()
  })

  it('mayDeclareServerIslands: an import of serverIsland in the app source', async () => {
    const none = project({ 'index.tsx': PAGE })
    expect(await mayDeclareServerIslands(none)).toBe(false)
    const some = project({ 'index.tsx': `import { serverIsland } from '@pyreon/zero'\n${PAGE}` })
    expect(await mayDeclareServerIslands(some)).toBe(true)
    // A mention that is not an import (a comment, a doc string) does not count.
    const mention = project({ 'index.tsx': `// serverIsland() would go here\n${PAGE}` })
    expect(await mayDeclareServerIslands(mention)).toBe(false)
  })

  it('mayUseSessions: any source of the project that names @pyreon/zero/session, a test aside', async () => {
    const root = project({ 'index.tsx': PAGE })
    expect(await mayUseSessions(root)).toBe(false)
    writeFileSync(join(root, 'sign-in.test.ts'), "import { getSession } from '@pyreon/zero/session'\n")
    expect(await mayUseSessions(root)).toBe(false)
    writeFileSync(join(root, 'middleware.ts'), "export { sessionMiddleware } from '@pyreon/zero/session'\n")
    expect(await mayUseSessions(root)).toBe(true)
  })

  it('mayUseSessions: a dependency that brings the sessions', async () => {
    const lib = { pkg: { dependencies: { '@pyreon/zero': '*' } }, files: { 'lib/index.js': 'import{sessionMiddleware as s}from"@pyreon/zero/session";export{s}\n' } }
    expect(await mayUseSessions(withDeps({ 'our-auth': lib }))).toBe(true)
    // Also behind a package that has nothing to do with zero.
    expect(await mayUseSessions(withDeps({ plain: { pkg: { dependencies: { 'our-auth': '*' } }, files: {} }, 'our-auth': lib }, ['plain']))).toBe(true)
    expect(await mayUseSessions(withDeps({ other: { pkg: { dependencies: { '@pyreon/zero': '*' } }, files: { 'lib/index.js': '' } } }))).toBe(false)
  })

  it('the build is told: users without sessions, sessions, neither, and `users: true`', async () => {
    const flags = async (source: string, config: ZeroConfig = {}, command: 'build' | 'serve' = 'build') => {
      const root = withDeps({})
      writeFileSync(join(root, 'src/app.ts'), source)
      const { environments } = await resolveConfig({ root, configFile: false, logLevel: 'silent', plugins: [clientFlagsPlugin(config, 'ssr'), pyreon()] }, command)
      const define = environments.client?.define

      return [define?.__ZERO_SESSION__, define?.__ZERO_USERS__, define?.['globalThis.__PYREON_USERS__']]
    }
    expect(await flags("import { resetScope } from '@pyreon/reactivity'")).toEqual(['false', 'true', 'true'])
    expect(await flags("import { getSession } from '@pyreon/zero/session'")).toEqual(['true', 'true', 'true'])
    expect(await flags('export {}')).toEqual(['false', 'false', 'false'])
    expect(await flags('export {}', { users: true })).toEqual(['false', 'true', 'true'])
    expect(await flags('export const load = (name) => import(name)')).toEqual(['false', 'true', 'true'])
    expect(await flags('export const load = (name) => import(name)', { users: false })).toEqual(['false', 'false', 'false'])
    // The app's word counts for its sessions too: the check of the finished files stops such a build.
    expect(await flags("import { getSession } from '@pyreon/zero/session'", { users: false })).toEqual(['true', 'false', 'false'])
    expect(await flags('export {}', {}, 'serve')).toEqual([undefined, undefined, undefined])
  })

  it('the build log names what the search for sessions could not look into, and zero as the place for the option', async () => {
    const log = async (files: (root: string) => void, config: ZeroConfig = {}) => {
      const root = withDeps({})
      files(root)
      const said: string[] = []
      const customLogger = { ...createLogger('silent'), info: (text: string) => void said.push(text) }
      const { environments } = await resolveConfig({ root, configFile: false, customLogger, plugins: [{ name: 'pyreon-zero' }, clientFlagsPlugin(config, 'ssr'), pyreon()] }, 'build')

      return { users: environments.client?.define?.['globalThis.__PYREON_USERS__'], said }
    }
    // A build wrote it: only the search for sessions reads that folder.
    const linked = (root: string) => {
      mkdirSync(join(root, 'dist'))
      symlinkSync(join(root, 'src'), join(root, 'dist/linked'))
    }
    const found = await log(linked)
    expect(found.users).toBe('true')
    expect(found.said).toEqual([expect.stringMatching(/needs it: dist\/linked is a link, .*set `users: false` in the options of zero\(\)/)])
    expect(await log(linked, { users: false })).toEqual({ users: 'false', said: [] })
    const sessions = (root: string) => writeFileSync(join(root, 'src/app.ts'), "import { getSession } from '@pyreon/zero/session'")
    expect(await log(sessions)).toEqual({ users: 'true', said: [] })
    // Sessions for certain: what the search could not look into before it found them does not matter.
    const besideSrc = (root: string) => symlinkSync(join(root, 'src'), join(root, 'linked'))
    expect(await log((root) => (besideSrc(root), sessions(root)))).toEqual({ users: 'true', said: [] })
  })

  /** A project whose package.json depends on `deps`, each installed under node_modules. */
  function withDeps(deps: Record<string, { pkg: object; files: Record<string, string> }>, rootDeps = Object.keys(deps)): string {
    const root = project({ 'index.tsx': PAGE })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(rootDeps.map((d) => [d, '*'])) }))
    for (const [name, { pkg, files }] of Object.entries(deps)) {
      const dir = join(root, 'node_modules', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, ...pkg }))
      for (const [rel, src] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, rel)), { recursive: true })
        writeFileSync(join(dir, rel), src)
      }
    }

    return root
  }

  it('a server island declared only inside a dependency keeps the support in the build', async () => {
    // A component library: depends on @pyreon/server and ships a built file
    // that imports serverIsland (the shape a bundled lib has).
    const lib = {
      pkg: { dependencies: { '@pyreon/server': '*' } },
      files: { 'lib/index.js': 'import { serverIsland as e } from "@pyreon/server/client";\nexport const Cart = e(() => import("./cart.js"), { name: "Cart" });\n' },
    }
    const root = withDeps({ 'ui-lib': lib })
    expect(await mayDeclareServerIslands(root)).toBe(true)
    // ...and the build's define says so (the value zero's client compiles against).
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    expect((await hook({ root }, build))?.define?.__ZERO_SERVER_ISLANDS__).toBe('true')
    // Through a dependency of a dependency too.
    const outer = { pkg: { dependencies: { '@pyreon/zero': '*', 'ui-lib': '*' } }, files: { 'index.js': 'export {}\n' } }
    expect(await mayDeclareServerIslands(withDeps({ 'design-system': outer, 'ui-lib': lib }, ['design-system']))).toBe(true)
  })

  it('a dependency that cannot declare a server island is not scanned, and none means false', async () => {
    const plain = { pkg: { dependencies: { 'left-pad': '*' } }, files: { 'index.js': 'export const serverIsland = 1\n' } }
    const quiet = { pkg: { dependencies: { '@pyreon/server': '*' } }, files: { 'index.js': 'export const x = 1 // serverIsland\n' } }
    const root = withDeps({ plain, quiet })
    expect(await mayDeclareServerIslands(root)).toBe(false)
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    expect((await hook({ root }, build))?.define?.__ZERO_SERVER_ISLANDS__).toBe('false')
    // zero({ serverIslands: true }) keeps it regardless.
    const forced = clientFlagsPlugin({ serverIslands: true }, 'ssg').config as unknown as Hook
    expect((await forced({ root }, build))?.define?.__ZERO_SERVER_ISLANDS__).toBe('true')
  })

  it('an app with app pages keeps the DOM runtime apart from the island hydration code', async () => {
    const some = project({ 'index.tsx': PAGE, 'docs.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    const groups = (await hook({ root: some }, build))?.build?.rolldownOptions?.output?.codeSplitting?.groups ?? []
    const dom = groups.find((g) => g.name === 'pyreon-runtime')!
    const islands = groups.find((g) => g.name === 'islands-runtime')!
    // The island chunk takes only its own modules: a dependency it shares
    // with the app client must not drag every app page into it.
    expect(islands.includeDependenciesRecursively).toBe(false)
    expect(dom.priority).toBeGreaterThan(islands.priority)
    expect((dom.test as RegExp).test('/repo/packages/core/runtime-dom/src/hydrate.ts')).toBe(true)
    expect((islands.test as RegExp).test('/repo/packages/core/server/src/client.ts')).toBe(true)
    expect((islands.test as RegExp).test('/repo/packages/core/reactivity/src/signal.ts')).toBe(false)
  })

  it('keeps the framework runtime out of the entry: one shared runtime chunk the entry and the islands import', async () => {
    // Every page islands-only: the shape that shares the runtime with the entry.
    const some = project({ '_layout.tsx': `${LAYOUT}export const hydrate = 'islands'\n`, 'index.tsx': PAGE })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    const groups = (await hook({ root: some }, build))?.build?.rolldownOptions?.output?.codeSplitting?.groups ?? []
    const runtime = groups.find((g) => g.name === 'islands-runtime')!
    const entry = groups.find((g) => g.name === 'entry-deps')!
    const matches = (g: typeof runtime, id: string) => (typeof g.test === 'function' ? g.test(id) : g.test.test(id))
    // The signal module is the runtime's, source or lib chunk.
    for (const id of [
      '/repo/packages/core/reactivity/src/signal.ts',
      '/app/node_modules/@pyreon/reactivity/lib/_chunks/signal-HShCVx2e.js',
    ]) expect(matches(runtime, id), id).toBe(true)
    // The entry group takes the entry's own code and leaves every framework
    // runtime module to the runtime group (it would otherwise copy the
    // signal core the entry shares with the islands into the entry).
    for (const id of [
      '/repo/packages/core/reactivity/src/signal.ts',
      '/repo/packages/core/reactivity/src/batch.ts',
      '/repo/packages/core/core/src/h.ts',
      '/repo/packages/core/runtime-dom/src/mount.ts',
      '/repo/packages/core/server/src/client.ts',
      '/app/node_modules/@pyreon/reactivity/lib/index.js',
    ]) expect(matches(entry, id), id).toBe(false)
    for (const id of ['/app/src/entry-client.ts', '/repo/packages/zero/zero/src/client-marker.ts', '\0vite/preload-helper.js']) {
      expect(matches(entry, id), id).toBe(true)
    }
    expect(entry.priority).toBeGreaterThan(runtime.priority)
    expect(entry.includeDependenciesRecursively).toBe(false)
  })

  it('puts the server-island marker code in a group of its own, above the runtime', async () => {
    const some = project({ 'index.tsx': PAGE, 'docs.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    const groups = (await hook({ root: some }, build))?.build?.rolldownOptions?.output?.codeSplitting?.groups ?? []
    const group = groups.find((g) => g.name === 'islands-runtime')
    // A group takes its modules' dependencies along, and the runtime's barrel
    // imports the marker code; this one must not take the codec and the base.
    const si = groups.find((g) => g.name === 'server-island')
    expect(si?.priority).toBeGreaterThan(group?.priority ?? Infinity)
    expect(si?.includeDependenciesRecursively).toBe(false)
    for (const id of [
      '/repo/packages/core/server/src/server-island.ts',
      '/app/node_modules/@pyreon/server/lib/_chunks/server-island-Dc_g-L3.js',
      '/repo/packages/zero/zero/src/client-server-islands.ts',
      '/app/node_modules/@pyreon/zero/lib/_chunks/client-server-islands-BCLf9JJ3.js',
    ]) expect((si!.test as RegExp).test(id), id).toBe(true)
    for (const id of [
      '/repo/packages/core/server/src/server-island-render.ts',
      '/repo/packages/core/server/src/fragment-base.ts',
      '/repo/packages/core/server/src/client.ts',
      '/app/node_modules/@pyreon/server/lib/client.js',
      '/repo/packages/zero/zero/src/client-islands.ts',
    ]) expect((si!.test as RegExp).test(id), id).toBe(false)
  })

  it('puts island() and the prop encoder in a group of their own, above the runtime, in both shapes of app', async () => {
    // Hydrating needs only the decoder; the declaration and the encoder load
    // with the islands that render an island() in the browser.
    const islandsOnly = project({ 'index.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const mixed = project({ 'index.tsx': PAGE, 'docs.tsx': `${PAGE}export const hydrate = 'islands'\n` })
    const hook = clientFlagsPlugin({}, 'ssg').config as unknown as Hook
    for (const root of [islandsOnly, mixed]) {
      const groups = (await hook({ root }, build))?.build?.rolldownOptions?.output?.codeSplitting?.groups ?? []
      const runtime = groups.find((g) => g.name === 'islands-runtime')!
      const decl = groups.find((g) => g.name === 'island')!
      expect(decl.priority).toBeGreaterThan(runtime.priority)
      expect(decl.includeDependenciesRecursively).toBe(false)
      for (const id of [
        '/repo/packages/core/server/src/island.ts',
        '/repo/packages/core/server/src/island-codec.ts',
        '/app/node_modules/@pyreon/server/lib/_chunks/island-C6Yqa0o4.js',
      ]) expect((decl.test as RegExp).test(id), id).toBe(true)
      for (const id of [
        '/repo/packages/core/server/src/island-decode.ts',
        '/repo/packages/core/server/src/island-name.ts',
        '/repo/packages/core/server/src/client.ts',
        '/repo/packages/core/server/src/server-island.ts',
        '/app/node_modules/@pyreon/server/lib/client.js',
        '/repo/packages/zero/zero/src/client-islands.ts',
        '/repo/packages/zero/zero/src/tests/island.ts',
      ]) expect((decl.test as RegExp).test(id), id).toBe(false)
    }
  })
})
