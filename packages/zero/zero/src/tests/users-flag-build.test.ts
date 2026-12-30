/**
 * Real builds of an app that signs nobody out, and of one that does
 * (`globalThis.__PYREON_USERS__`, `@pyreon/vite-plugin`). What a sign-out
 * needs is in the finished files or it is not: a wrong "not" has to stop the
 * build. Which sources count, and the builds of an app without zero, are in the
 * tests of that plugin.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { _NO_USERS } from '@pyreon/reactivity/internal'
import pyreon, { type PyreonPluginOptions } from '@pyreon/vite-plugin'
import { build, type Plugin, type UserConfig } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ZeroConfig } from '../types'
import { zeroPlugin } from '../vite-plugin'
import { testCacheDir } from './vite-test-cache'

const PACKAGE = resolve(import.meta.dirname, '../..')
const AUTH = resolve(PACKAGE, '../../fundamentals/auth/src/index.ts')
/** The key of the registry, in every build that can clear anything. */
const REGISTRY = 'pyreon/reset'

const dirs: string[] = []

// A build takes it from here, and an app is built for production.
beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'))

afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const FILES = {
  'package.json': '{ "dependencies": { "@pyreon/zero": "*" } }',
  'index.html': '<head></head><div id="app"><!--pyreon-app--></div><script type="module" src="/src/entry-client.ts"></script>',
  'src/entry-client.ts': "import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\nstartClient({ routes })\n",
  'src/routes/index.tsx': 'export default function Home() { return <h1>home</h1> }\n',
}

interface App {
  files?: Record<string, string>
  zero?: ZeroConfig
  pyreon?: PyreonPluginOptions
  vite?: UserConfig
}

/** Builds the app, inside the package so that `@pyreon/*` resolves. Returns the code of its client and of its server. */
async function app({ files = {}, zero = {}, pyreon: options, vite = {} }: App): Promise<{ client: string; server: string }> {
  const root = mkdtempSync(join(PACKAGE, '.users-flag-'))
  dirs.push(root)
  for (const [file, source] of Object.entries({ ...FILES, ...files })) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  // Its package.json makes it a package of its own: `@pyreon/zero` is installed in it.
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  symlinkSync(PACKAGE, join(root, 'node_modules/@pyreon/zero'), 'dir')
  await build({
    cacheDir: testCacheDir(),
    ...vite,
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { conditions: ['bun'], ...vite.resolve },
    plugins: [pyreon(options), zeroPlugin({ mode: 'spa', ...zero }), vite.plugins],
  })
  const code = (dir: string): string =>
    readdirSync(join(root, 'dist'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.js') && file.startsWith(dir))
      .map((file) => readFileSync(join(root, 'dist', file), 'utf8'))
      .join('\n')

  return { client: code('assets/'), server: code('server/') }
}

const page = (head: string, body: string): Record<string, string> => ({
  'src/routes/index.tsx': `${head}\nexport default function Home() { return ${body} }\n`,
})

const button = (run: string): string => `<button onClick={() => ${run}}>Sign out</button>`

/** A module that is in no file: only the finished build knows what it does. */
const generated = (source: string): Plugin => ({
  name: 'generated',
  resolveId: (id) => (id === 'virtual:sign-out' ? '\0sign-out' : null),
  load: (id) => (id === '\0sign-out' ? source : null),
})

const SIGN_OUT = "import { resetScope } from '@pyreon/reactivity'\nexport const signOut = () => resetScope('user')\n"
const GENERATED = { files: page("import { signOut } from 'virtual:sign-out'", button('signOut()')), vite: { plugins: [generated(SIGN_OUT)] } }

describe('the client build', () => {
  it('of an app that signs nobody out has nothing of a reset', async () => {
    const { client } = await app({ files: page("import { Form } from '@pyreon/zero/actions'", '<Form action="/x">hi</Form>') })
    expect(client).toContain('createElement')
    expect(client).not.toContain(REGISTRY)
    expect(client).not.toContain('__PYREON_USERS__')
  }, 60_000)

  it.each<[string, App]>([
    ['calls resetScope', { files: page("import { resetScope } from '@pyreon/reactivity'", button("resetScope('user')")) }],
    [
      'calls it through a re-export',
      {
        files: {
          'src/session.ts': "export { resetScope as signOff } from '@pyreon/reactivity'\n",
          ...page("import { signOff } from '../session'", button("signOff('user')")),
        },
      },
    ],
    ['loads it when it is needed', { files: page('', button("import('@pyreon/reactivity').then((all) => all.resetScope('user'))")) }],
    [
      'has a dependency that calls it',
      {
        files: {
          'package.json': '{ "dependencies": { "@pyreon/zero": "*", "our-auth": "*" } }',
          'node_modules/our-auth/package.json': '{ "name": "our-auth", "type": "module", "main": "index.js", "dependencies": { "@pyreon/reactivity": "*" } }',
          'node_modules/our-auth/index.js': SIGN_OUT,
          ...page("import { signOut } from 'our-auth'", button('signOut()')),
        },
      },
    ],
    [
      'signs out with @pyreon/auth',
      { files: page("import { createAuth } from '@pyreon/auth'\nconst auth = () => createAuth({} as never)", button('auth().signOut()')), vite: { resolve: { alias: { '@pyreon/auth': AUTH } } } },
    ],
    ['renders <UserScope>', { files: page("import { UserScope } from '@pyreon/core'", '<UserScope>hi</UserScope>') }],
    ['says `users: true`', { ...GENERATED, zero: { users: true } }],
    ['loads something from outside the build', { vite: { build: { rolldownOptions: { external: ['our-widget'] } } } }],
  ])('of an app that %s registers what a reset clears', async (_name, one) => {
    const { client } = await app(one)
    expect(client).toContain(REGISTRY)
    expect(client).not.toContain(_NO_USERS)
  }, 60_000)

  it('stops when resetScope came from generated code', async () => {
    await expect(app(GENERATED)).rejects.toThrow(/uses resetScope\(\) or <UserScope>.*Set `users: true` in the options of zero\(\)/s)
  }, 60_000)

  it('of an app that says `users: false` has nothing of a reset, whatever its scripts load', async () => {
    const script = { 'scripts/shoot.mjs': 'await import(process.argv[2])\n' }
    expect((await app({ files: script })).client).toContain(REGISTRY)
    expect((await app({ files: script, zero: { users: false } })).client).not.toContain(REGISTRY)
  }, 60_000)

  it.each<[string, App]>([
    ['calls resetScope', { files: page("import { resetScope } from '@pyreon/reactivity'", button("resetScope('user')")) }],
    ['has sessions', { files: page("import { useSession } from '@pyreon/zero/session'", '<p>{() => String(useSession())}</p>') }],
  ])('stops when an app says `users: false` and %s', async (_name, one) => {
    await expect(app({ ...one, zero: { users: false } })).rejects.toThrow(/assets\/.*\.js uses resetScope\(\) or <UserScope>.*`users: false` in the options of zero\(\) in the Vite config says that nobody signs out/s)
  }, 60_000)

  it('stops when <UserScope> came from generated code', async () => {
    const shell = "import { h } from '@pyreon/core'\nimport { UserScope } from '@pyreon/core'\nexport const signOut = () => h(UserScope, null)\n"
    await expect(app({ ...GENERATED, vite: { plugins: [generated(shell)] } })).rejects.toThrow(/Set `users: true`/)
  }, 60_000)

  it('stops when resetScope came from a file outside the project', async () => {
    const outside = mkdtempSync(join(PACKAGE, '.users-flag-'))
    dirs.push(outside)
    writeFileSync(join(outside, 'session.ts'), SIGN_OUT)
    const shared = { files: page("import { signOut } from 'shared/session'", button('signOut()')), vite: { resolve: { alias: { shared: outside } } } }
    await expect(app(shared)).rejects.toThrow(/Set `users: true`/)
  }, 60_000)
})

describe('the server build', () => {
  it('has the value of the client build, and its own entry does not count as a sign-out', async () => {
    const { client, server } = await app({ zero: { mode: 'ssr' } })
    expect(client).not.toContain(REGISTRY)
    expect(server).toContain('home')
    expect(server).not.toContain('__PYREON_USERS__')
  }, 60_000)

  it('stops when only the server has resetScope', async () => {
    const onServer = page('', '<h1>{import.meta.env.SSR ? import("virtual:sign-out").then((all) => String(all.signOut)) : "home"}</h1>')
    await expect(app({ files: onServer, zero: { mode: 'ssr' }, vite: { plugins: [generated(SIGN_OUT)] } })).rejects.toThrow(/Set `users: true`/)
    // It knows whose word that was.
    await expect(app({ files: onServer, zero: { mode: 'ssr', users: false }, vite: { plugins: [generated(SIGN_OUT)] } })).rejects.toThrow(/`users: false` in the options of zero\(\)/)
    await expect(app({ files: onServer, zero: { mode: 'ssr' }, pyreon: { users: false }, vite: { plugins: [generated(SIGN_OUT)] } })).rejects.toThrow(/`users: false` in the options of pyreon\(\)/)
  }, 60_000)
})
