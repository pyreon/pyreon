/**
 * What a generated entry imports has to be there in every app. An app lists
 * `@pyreon/zero`; the packages behind it are installed under zero, where a
 * strict install (pnpm, a workspace) hides them from the app's own files.
 * The other build tests put their app inside this package, where everything
 * resolves. This one is outside of the workspace, with zero, what zero asks an
 * app to install, and the router, which a layout imports.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { parseSync } from 'oxc-parser'
import { build } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _internal } from '../ssg-plugin'
import { renderSsrEntrySource } from '../ssr-build-shared'
import type { ZeroConfig } from '../types'
import { zeroPlugin } from '../vite-plugin'

const PACKAGE = resolve(import.meta.dirname, '../..')
const { peerDependencies } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as { peerDependencies: Record<string, string> }
const LISTED = ['@pyreon/router', ...Object.keys(peerDependencies).filter((name) => name.startsWith('@pyreon/'))]

const FROM_ZERO = /^(?:virtual:zero|@pyreon\/zero)\//

/** Every module a source needs, and the ones it only tries to load. */
function importsOf(source: string): { needed: string[]; tried: string[] } {
  const { errors, module } = parseSync('entry.js', source, { sourceType: 'module' })
  expect(errors).toEqual([])
  const { staticImports, staticExports, dynamicImports } = module

  return {
    needed: [
      ...staticImports.map((one) => one.moduleRequest.value),
      ...staticExports.flatMap((one) => one.entries.flatMap(({ moduleRequest }) => (moduleRequest ? [moduleRequest.value] : []))),
    ],
    tried: dynamicImports.map(({ moduleRequest }) => source.slice(moduleRequest.start, moduleRequest.end)),
  }
}

describe('a generated entry imports only what zero brings', () => {
  it.each([
    ['ssg', _internal.renderSsgEntrySource(['en', 'cs'], 'ssr', { '/blog/**': { renderMode: 'ssg' } })],
    ['ssr', renderSsrEntrySource({ kind: 'ssr' })],
    ['isr', renderSsrEntrySource({ kind: 'isr' })],
  ])('%s', (_kind, source) => {
    const { needed, tried } = importsOf(source)
    expect(needed).toContain('@pyreon/zero/server')
    expect(needed.filter((name) => !FROM_ZERO.test(name))).toEqual([])
    // An app without `@pyreon/styler` goes on without it.
    expect(tried.filter((name) => name !== '"@pyreon/styler"')).toEqual([])
  })
})

describe('an app that lists none of the packages behind zero', () => {
  const dirs: string[] = []

  beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'))

  afterEach(() => {
    vi.unstubAllEnvs()
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const FILES = {
    'package.json': JSON.stringify({ type: 'module', dependencies: Object.fromEntries(['@pyreon/zero', ...LISTED].map((name) => [name, '*'])) }),
    'index.html': '<head></head><div id="app"><!--pyreon-app--></div><script type="module" src="/src/entry-client.ts"></script>',
    'src/entry-client.ts': "import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\nstartClient({ routes })\n",
    'src/routes/_layout.tsx': "import { RouterView } from '@pyreon/router'\nexport function layout() { return <main><RouterView /></main> }\n",
    'src/routes/index.tsx': 'export default function Home() { return <h1>home page</h1> }\n',
    'src/routes/members.tsx': 'export const guard = () => false\nexport default function Members() { return <h1>members page</h1> }\n',
  }

  /** Builds the app and returns the folder with the result. */
  async function app(zero: ZeroConfig): Promise<string> {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-only-zero-')))
    dirs.push(root)
    for (const [file, source] of Object.entries(FILES)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), source)
    }
    mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
    symlinkSync(PACKAGE, join(root, 'node_modules/@pyreon/zero'), 'dir')
    for (const name of LISTED) symlinkSync(realpathSync(join(PACKAGE, 'node_modules', name)), join(root, 'node_modules', name), 'dir')
    // The setup is what it says: the app does not see a package behind zero.
    expect(() => createRequire(join(root, 'package.json')).resolve('@pyreon/server/package.json')).toThrow()
    await build({
      cacheDir: join(root, 'node_modules/.vite'),
      root,
      configFile: false,
      logLevel: 'silent',
      resolve: { conditions: ['bun'] },
      plugins: [
        // The bundler looks for what it cannot find in the folder the process started in: here this package, in an app the app.
        { name: 'started-in-the-app', options: (options) => ({ ...options, cwd: root }) },
        pyreon(),
        zeroPlugin(zero),
      ],
    })

    return join(root, 'dist')
  }

  it('builds its static pages', async () => {
    const dist = await app({ mode: 'ssg', ssg: { paths: ['/', '/members'] } })
    expect(readFileSync(join(dist, 'index.html'), 'utf8')).toContain('<h1>home page</h1>')
    // Its guard refused it in the build, where nobody visits.
    expect(readFileSync(join(dist, 'members/index.html'), 'utf8')).not.toContain('members page')
  }, 60_000)

  it('builds its server', async () => {
    const entry = pathToFileURL(join(await app({ mode: 'ssr' }), 'server/entry-server.js')).href
    // In a process of its own: this one holds the packages already.
    const ask = `const { default: server } = await import(${JSON.stringify(entry)})
const answer = await server(new Request('http://localhost/'))
console.log(answer.status, await answer.text())`
    const answer = execFileSync(process.execPath, ['--input-type=module', '-e', ask], { encoding: 'utf8' })
    expect(answer).toMatch(/^200 /)
    expect(answer).toContain('<h1>home page</h1>')
  }, 60_000)
})
