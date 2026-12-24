// @vitest-environment happy-dom
/**
 * `signOut()` in a finished app that knows nothing of `resetScope`: it uses `useOidc`, has the packages from npm (their
 * `lib/`), and was built for production by Vite or by esbuild. A bundler leaves out what no import names, so the sources,
 * where every module runs as a whole, cannot stand in for it. CI runs the tests after the bootstrap; here build
 * `@pyreon/reactivity` and `@pyreon/auth` first.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { UseOidcResult } from '../index'
import { build as esbuild } from 'esbuild'
import { build as vite } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const WORKSPACE = resolve(import.meta.dirname, '../../../..')
const INSTALLED = { auth: 'fundamentals/auth', reactivity: 'core/reactivity' }
const ISSUER = 'https://idp.example'

/** An app that signs in with a provider that sends no ID token, and a header it can show. */
const APP = `
import { useOidc } from '@pyreon/auth'
import { effect, signal } from '@pyreon/reactivity'

const answers = {
  '/.well-known/openid-configuration': { issuer: '${ISSUER}', authorization_endpoint: '${ISSUER}/authorize', token_endpoint: '${ISSUER}/token', jwks_uri: '${ISSUER}/jwks' },
  '/token': { access_token: 'at-of-ada', token_type: 'Bearer' },
}
const auth = useOidc({
  issuer: '${ISSUER}',
  clientId: 'app',
  redirectUri: 'https://app.example/cb',
  scope: 'profile',
  redirect: (url) => (globalThis.went = url),
  fetch: async (url) => Response.json(answers[new URL(url).pathname]),
})
globalThis.app = {
  auth,
  isWhole: signal(true),
  header: (name) => effect(() => void (document.title = name(auth.accessToken()))),
}
`

interface App {
  auth: UseOidcResult
  isWhole: { (): boolean; set(is: boolean): void }
  /** Shows who is signed in, until it is disposed. */
  header(name: (token: string | null) => string): { dispose(): void }
}

const g = globalThis as { app?: App | undefined; went?: string | undefined }
const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-auth-built-')))
const built: Record<string, string> = {}

beforeAll(async () => {
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  for (const [name, dir] of Object.entries(INSTALLED)) symlinkSync(join(WORKSPACE, dir), join(root, 'node_modules/@pyreon', name), 'dir')
  writeFileSync(join(root, 'main.js'), APP)
  const input = join(root, 'main.js')
  // Vite takes it from here, and an app is built for production.
  vi.stubEnv('NODE_ENV', 'production')
  await vite({
    root,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    build: { rolldownOptions: { input, output: { entryFileNames: 'app.js' } }, assetsDir: '.', outDir: 'vite' },
  })
  await esbuild({
    entryPoints: [input],
    outfile: join(root, 'esbuild/app.js'),
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  vi.unstubAllEnvs()
  for (const by of ['vite', 'esbuild']) built[by] = readFileSync(join(root, by, 'app.js'), 'utf8').replaceAll('import.meta.url', '"https://app.example/app.js"')
}, 60_000)

afterAll(() => rmSync(root, { recursive: true, force: true }))

let listens: { mock: { calls: Parameters<typeof addEventListener>[] } } | undefined

afterEach(() => {
  for (const [type, listener, options] of listens?.mock.calls ?? []) removeEventListener(type, listener, options)
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.documentElement.removeAttribute('style')
  // The next document has a Pyreon of its own.
  for (const key of Object.getOwnPropertySymbols(globalThis)) if (key.description?.startsWith('pyreon')) Reflect.deleteProperty(globalThis, key)
})

/** The app in a new document, with somebody signed in. */
async function signedIn(bundler: string) {
  const loads = vi.spyOn(location, 'reload').mockImplementation(() => {})
  listens = vi.spyOn(globalThis, 'addEventListener')
  // Not imported: a module runs once only.
  // oxlint-disable-next-line no-new-func
  new Function(built[bundler]!)()
  const { auth, header, isWhole } = g.app!
  await auth.signIn()
  await auth.handleCallback(`https://app.example/cb?code=x&state=${new URL(g.went!).searchParams.get('state')}`)
  expect([auth.status(), auth.accessToken()]).toEqual(['signedIn', 'at-of-ada'])

  return { auth, header, isWhole, loads }
}

it('the packages are built (without them the rest would say nothing)', () => {
  for (const dir of Object.values(INSTALLED)) expect(existsSync(join(WORKSPACE, dir, 'lib/index.js')), dir).toBe(true)
})

describe.each(['vite', 'esbuild'])('built with %s', (bundler) => {
  it('a sign-out in another tab: this one hides the page and loads it again', async () => {
    const { loads } = await signedIn(bundler)
    const stamp = `${Date.now()}.anothertab`
    localStorage.setItem('pyreon:reset', stamp)
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset', newValue: stamp }))

    expect(loads).toHaveBeenCalledOnce()
    expect(document.documentElement.getAttribute('style')).toMatch(/content-visibility: hidden|display: none/)
  })

  it('a header that failed once and is right again: signOut() works, and the page stays', async () => {
    const { auth, header, isWhole, loads } = await signedIn(bundler)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const shown = header((token) => {
      if (!isWhole()) throw new Error('broken')

      return token ?? 'nobody'
    })
    isWhole.set(false)
    isWhole.set(true)
    await auth.signOut()

    expect([auth.status(), document.title, loads.mock.calls.length]).toEqual(['signedOut', 'nobody', 0])
    shown.dispose()
  })

  it('a header that cannot show nobody makes signOut() fail, and the page is loaded again', async () => {
    const { auth, header, loads } = await signedIn(bundler)
    const shown = header((token) => token!.toUpperCase())
    await expect(auth.signOut()).rejects.toThrow(/1 of the resets failed/)

    expect([auth.status(), document.title, loads.mock.calls.length]).toEqual(['signedOut', 'AT-OF-ADA', 1])
    shown.dispose()
  })
})
