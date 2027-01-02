/**
 * A published library that is built on Pyreon has the app's copy of Pyreon on a
 * server: in the dev server and in a server build, however it was installed.
 *
 * Runs the real Vite on projects in a temporary folder. Their `@pyreon/core` is
 * a small module with one object: two copies of it are two objects.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type InlineConfig, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appPackages } from '../app-packages'
import { isPyreon, librariesOn } from '../libraries'

let folder = ''
let server: ViteDevServer | undefined

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-library-')))
})

afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(folder, { recursive: true, force: true })
})

function put(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(folder, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
}

function link(from: string, to: string): void {
  mkdirSync(dirname(join(folder, from)), { recursive: true })
  symlinkSync(join(folder, to), join(folder, from))
}

const on = (...names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, '*']))

/** A package that is a module, in `dir`. */
const pack = (dir: string, name: string, more: object, code: string): Record<string, string> => ({
  [`${dir}/package.json`]: JSON.stringify({ name, version: '1.0.0', type: 'module', exports: './index.js', ...more }),
  [`${dir}/index.js`]: code,
})

const core = (dir: string) => pack(dir, '@pyreon/core', {}, 'export const state = {}\n')

/** It names Pyreon, and brings `words` and a CommonJS package along. */
const ui = (dir: string) =>
  pack(
    dir,
    'demo-ui',
    { peerDependencies: on('@pyreon/core'), dependencies: on('words', 'cjs-part') },
    "import part from 'cjs-part'\nexport { state } from '@pyreon/core'\nexport { version as words } from 'words'\nexport const cjs = part.join('a', 'b')\n",
  )

const words = (dir: string, version: string) => pack(dir, 'words', { version }, `export const version = '${version}'\n`)

const cjsPart = (dir: string): Record<string, string> => ({
  [`${dir}/package.json`]: JSON.stringify({ name: 'cjs-part', version: '1.0.0', main: 'index.js' }),
  [`${dir}/index.js`]: "const path = require('node:path')\nexports.join = (a, b) => path.posix.join(a, b)\n",
})

/** It does not name Pyreon, only the library. */
const widgets = (dir: string) => pack(dir, 'widgets', { dependencies: on('demo-ui') }, "export { state } from 'demo-ui'\n")

/** An app in `dir`: its page says whether each package has the state that it has. */
const app = (dir: string, dependencies: string[]): Record<string, string> => ({
  [`${dir}/package.json`]: JSON.stringify({ name: 'app', type: 'module', dependencies: on('@pyreon/core', ...dependencies) }),
  [`${dir}/src/page.js`]: [
    "import { state } from '@pyreon/core'",
    ...dependencies.map((name, i) => `import * as m${i} from '${name}'`),
    `const all = { ${dependencies.map((name, i) => `'${name}': m${i}`).join(', ')} }`,
    "const say = ({ state: its, version, ...more }) => ({ ...(its && { one: its === state }), ...(version && { version }), ...more })",
    'export const seen = Object.fromEntries(Object.entries(all).map(([name, m]) => [name, say(m)]))',
    '',
  ].join('\n'),
})

const config = (dir: string, plugin = pyreon()): InlineConfig => ({ root: join(folder, dir), configFile: false, logLevel: 'silent', plugins: [plugin] })

async function inDev(dir: string): Promise<unknown> {
  server = await createServer({ ...config(dir), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })

  return (await server.ssrLoadModule('/src/page.js')).seen
}

async function whenBuilt(dir: string, plugin?: ReturnType<typeof pyreon>): Promise<{ seen: unknown; outside: string[] }> {
  await build({ ...config(dir, plugin), build: { ssr: 'src/page.js', outDir: 'out', minify: false } })
  const show = "const { seen } = await import('./out/page.js'); console.log(JSON.stringify(seen))"
  const seen: unknown = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', show], { cwd: join(folder, dir), encoding: 'utf8' }))
  const out = join(folder, dir, 'out')
  const code = readdirSync(out).filter((file) => file.endsWith('.js')).map((file) => readFileSync(join(out, file), 'utf8')).join('\n')

  return { seen, outside: [...new Set([...code.matchAll(/^import .*?["']([^"']+)["'];?$/gm)].map((m) => m[1]!))].filter((id) => !id.startsWith('node:')).sort() }
}

const found = (dir: string): string[] => librariesOn(isPyreon, appPackages(join(folder, dir))).map(({ way }) => way.join(' > ')).sort()

describe('a library that is built on Pyreon', () => {
  it('has the copy of the app when npm installed it', async () => {
    put({
      ...app('.', ['words', 'demo-ui', 'widgets']),
      ...core('node_modules/@pyreon/core'),
      ...ui('node_modules/demo-ui'),
      ...widgets('node_modules/widgets'),
      ...words('node_modules/words', '2.0.0'),
      ...cjsPart('node_modules/cjs-part'),
      // npm gives the library the version that it asks for.
      ...words('node_modules/demo-ui/node_modules/words', '1.0.0'),
    })
    const seen = { words: { version: '2.0.0' }, 'demo-ui': { one: true, words: '1.0.0', cjs: 'a/b' }, widgets: { one: true } }

    expect(await inDev('.')).toEqual(seen)
    expect(await whenBuilt('.')).toEqual({ seen, outside: ['cjs-part', 'words'] })
  })

  it.each(['.pnpm', '.bun'])('has the copy of the app when %s holds the packages', async (store) => {
    const its = (name: string) => `node_modules/${store}/${name}@1.0.0/node_modules`
    put({
      ...app('.', ['demo-ui', 'widgets']),
      ...core(`${its('core')}/@pyreon/core`),
      ...ui(`${its('demo-ui')}/demo-ui`),
      ...widgets(`${its('widgets')}/widgets`),
      ...words(`${its('words')}/words`, '1.0.0'),
      ...cjsPart(`${its('cjs-part')}/cjs-part`),
    })
    // The app has a link to what it names, and each package to what it needs.
    for (const [at, name, from = name] of [
      ['node_modules', '@pyreon/core', 'core'],
      ['node_modules', 'demo-ui'],
      ['node_modules', 'widgets'],
      [its('demo-ui'), '@pyreon/core', 'core'],
      [its('demo-ui'), 'words'],
      [its('demo-ui'), 'cjs-part'],
      [its('widgets'), 'demo-ui'],
    ] as [string, string, string?][]) {
      link(`${at}/${name}`, `${its(from)}/${name}`)
    }
    const seen = { 'demo-ui': { one: true, words: '1.0.0', cjs: 'a/b' }, widgets: { one: true } }

    expect(await inDev('.')).toEqual(seen)
    // Node cannot find `words` from the bundle here, so the bundle has it.
    expect(await whenBuilt('.')).toEqual({ seen, outside: [] })
  })

  it('has the copy of the app when a package of the workspace brings it along', async () => {
    put({
      ...app('apps/site', ['own-ui']),
      ...core('node_modules/@pyreon/core'),
      ...pack('packages/own-ui', 'own-ui', { dependencies: on('demo-ui') }, "export { state, words, cjs } from 'demo-ui'\n"),
      ...ui('node_modules/demo-ui'),
      ...words('node_modules/words', '1.0.0'),
      ...cjsPart('node_modules/cjs-part'),
    })
    link('node_modules/own-ui', 'packages/own-ui')
    const seen = { 'own-ui': { one: true, words: '1.0.0', cjs: 'a/b' } }

    expect(await inDev('apps/site')).toEqual(seen)
    expect(await whenBuilt('apps/site')).toEqual({ seen, outside: ['cjs-part', 'words'] })
  })

  it('has its own version in each of two apps that are built with one plugin object', async () => {
    put({
      ...app('apps/a', ['demo-ui']),
      ...words('apps/a/node_modules/words', '1.0.0'),
      ...app('apps/b', ['demo-ui']),
      ...words('apps/b/node_modules/words', '2.0.0'),
      ...core('node_modules/@pyreon/core'),
      ...ui('node_modules/demo-ui'),
      ...words('node_modules/demo-ui/node_modules/words', '1.0.0'),
      ...cjsPart('node_modules/cjs-part'),
    })
    const plugin = pyreon()
    const seen = { 'demo-ui': { one: true, words: '1.0.0', cjs: 'a/b' } }
    expect((await whenBuilt('apps/a', plugin)).seen).toEqual(seen)
    expect((await whenBuilt('apps/b', plugin)).seen).toEqual(seen)
  })
})

describe('a library that needs a native addon', () => {
  const addon = (dir: string, version: string, more: object, code: string) => ({
    ...pack(dir, 'addon', { version, ...more }, code),
    [`${dir}/build/addon.node`]: '\u0000\u0001 not JavaScript',
  })

  /** As the loaders of napi-rs do it: no import, so only the package.json shows it. */
  const LOADS = "import { createRequire } from 'node:module'\nexport const load = () => createRequire(import.meta.url)('./build/addon.node')\nexport const kind = 'addon'\n"
  const library = (code: string) => ({
    ...app('.', ['demo-ui']),
    ...core('node_modules/@pyreon/core'),
    ...pack('node_modules/demo-ui', 'demo-ui', { peerDependencies: on('@pyreon/core'), dependencies: on('addon'), sideEffects: false }, code),
  })

  const USES = "export { state } from '@pyreon/core'\nexport { kind } from 'addon'\n"
  const says = /"demo-ui" needs "addon", which has a native addon.*Install addon@1\.0\.0 in your app/

  it('stops the build when it has a version of its own', async () => {
    put({
      ...library(USES),
      ...addon('node_modules/addon', '2.0.0', { napi: {} }, LOADS),
      ...addon('node_modules/demo-ui/node_modules/addon', '1.0.0', { napi: {} }, LOADS),
    })
    await expect(whenBuilt('.')).rejects.toThrow(says)
  })

  it('stops the build when a file of it loads the addon', async () => {
    put({ ...library(USES), ...addon('node_modules/demo-ui/node_modules/addon', '1.0.0', {}, "import './build/addon.node'\nexport const kind = 'addon'\n") })
    await expect(whenBuilt('.')).rejects.toThrow(says)
  })

  it('stops the build when the library imports more after it', async () => {
    put({
      ...library(`${USES}export { version } from './more.js'\n`),
      'node_modules/demo-ui/more.js': "export { version } from 'words'\n",
      ...words('node_modules/demo-ui/node_modules/words', '1.0.0'),
      ...addon('node_modules/demo-ui/node_modules/addon', '1.0.0', { napi: {} }, LOADS),
    })
    await expect(whenBuilt('.')).rejects.toThrow(says)
  })

  it('leaves it to Node when the app has that version', async () => {
    put({ ...library(USES), ...addon('node_modules/addon', '1.0.0', { napi: {} }, LOADS) })
    expect(await whenBuilt('.')).toEqual({ seen: { 'demo-ui': { one: true, kind: 'addon' } }, outside: ['addon'] })
  })

  it('builds when a package behind one of Pyreon has it, for code that a server does not run', async () => {
    // As `@pyreon/zero` brings Vite, and Vite its bundler. With pnpm the app sees neither.
    const tool = 'node_modules/@pyreon/core/node_modules/tool'
    put({
      ...app('.', []),
      ...pack('node_modules/@pyreon/core', '@pyreon/core', { dependencies: on('tool') }, "export const state = {}\nexport const build = () => import('tool')\n"),
      ...pack(tool, 'tool', { dependencies: on('addon') }, "export { load } from 'addon'\n"),
      ...addon(`${tool}/node_modules/addon`, '1.0.0', { napi: {} }, LOADS),
      'src/page.js': "import { build, state } from '@pyreon/core'\nexport const seen = { state, build: typeof build }\n",
    })
    expect(await whenBuilt('.')).toEqual({ seen: { state: {}, build: 'function' }, outside: [] })
  })

  it('builds when the app does not use that part of the library', async () => {
    put({
      ...library("export { state } from '@pyreon/core'\nexport { draw } from './draw.js'\n"),
      'node_modules/demo-ui/draw.js': "import { load } from 'addon'\nexport const draw = () => load()\n",
      'src/page.js': "import { state } from '@pyreon/core'\nimport { state as its } from 'demo-ui'\nexport const seen = { one: state === its }\n",
      ...addon('node_modules/demo-ui/node_modules/addon', '1.0.0', { napi: {}, sideEffects: false }, LOADS),
    })
    expect(await whenBuilt('.')).toEqual({ seen: { one: true }, outside: [] })
  })
})

describe('librariesOn', () => {
  it('finds what names the framework, and the modules that need such a library', () => {
    put({
      ...app('.', ['plain', 'widgets', 'a', 'cjs-user', 'not-installed']),
      ...pack('node_modules/plain', 'plain', { dependencies: on('zod-like'), devDependencies: on('@pyreon/core') }, ''),
      ...pack('node_modules/zod-like', 'zod-like', {}, ''),
      ...widgets('node_modules/widgets'),
      ...ui('node_modules/demo-ui'),
      // Two that need each other, and one of them the library, as a peer.
      ...pack('node_modules/a', 'a', { dependencies: on('b') }, ''),
      ...pack('node_modules/b', 'b', { dependencies: on('a'), peerDependencies: on('demo-ui') }, ''),
      // Node loads this one, and what only it needs.
      'node_modules/cjs-user/package.json': JSON.stringify({ name: 'cjs-user', main: 'index.js', dependencies: on('demo-ui', 'behind-cjs') }),
      ...pack('node_modules/behind-cjs', 'behind-cjs', { dependencies: on('@pyreon/core') }, ''),
    })

    expect(found('.')).toEqual(['a', 'a > b', 'widgets', 'widgets > demo-ui'])
  })

  it('finds one that only the version of another library brings along', () => {
    put({
      ...app('.', ['words', 'widgets']),
      ...words('node_modules/words', '2.0.0'),
      ...pack('node_modules/widgets', 'widgets', { dependencies: on('words') }, ''),
      ...pack('node_modules/widgets/node_modules/words', 'words', { dependencies: on('@pyreon/core') }, ''),
    })

    expect(found('.')).toEqual(['widgets', 'widgets > words'])
  })

  it('finds nothing without a package.json', () => {
    expect(found('.')).toEqual([])
  })
})
