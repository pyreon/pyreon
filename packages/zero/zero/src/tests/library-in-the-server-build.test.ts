// @vitest-environment node
/**
 * The server bundle of `zero build`, for a server and for static pages: an
 * installed library that is built on Pyreon has the app's copy of it, and what
 * the app says under `ssr` in its Vite config counts.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger, type InlineConfig } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { vercelAdapter } from '../adapters'
import type { ZeroConfig } from '../types'
import { zeroPlugin } from '../vite-plugin'
import { askBuiltServer } from './built-server'
import { testCacheDir } from './vite-test-cache'

const pack = (name: string, more: object, files: Record<string, string>): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '1.0.0', type: 'module', exports: './index.js', ...more }),
  ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`node_modules/${name}/${file}`, text])),
})

const ON_PYREON = { peerDependencies: { '@pyreon/core': '*' } }

const FILES = {
  'package.json': JSON.stringify({ name: 'app', type: 'module', dependencies: { 'demo-ui': '1', 'kept-out': '1', 'no-extension': '1', 'two-builds': '1' } }),
  'index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'src/entry-client.ts': "import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n",
  'src/routes/index.tsx':
    "import { Names, Theme } from 'demo-ui'\nimport { kept } from 'kept-out'\nimport { word } from 'no-extension'\nimport { made } from 'two-builds'\nexport default () => <Theme name=\"dark\"><Names each={['a', 'b']} /><b>{kept} {word}</b><i>{made}</i></Theme>\n",
  // As `tsc` writes a library. It fails with a second copy: a context and `<For>` belong to one.
  ...pack('demo-ui', ON_PYREON, {
    'index.js': [
      "import { createContext, For, provide, useContext } from '@pyreon/core'",
      "import { jsx } from '@pyreon/core/jsx-runtime'",
      "const Name = createContext('no theme')",
      'export function Theme(props) { provide(Name, props.name); return props.children }',
      "export function Names(props) { const theme = useContext(Name); return jsx('ul', { title: theme, children: jsx(For, { each: () => props.each, by: (n) => n, children: (n) => jsx('li', { children: n }) }) }) }",
      '',
    ].join('\n'),
  }),
  // It would be a part of the bundle, as it names Pyreon.
  ...pack('kept-out', ON_PYREON, { 'index.js': "export const kept = 'kept'\n" }),
  // Node does not find `./word`, a bundler does.
  ...pack('no-extension', {}, { 'index.js': "export { word } from './word'\n", 'word.js': "export const word = 'word'\n" }),
  ...pack('two-builds', { exports: { node: './node.js', worker: './worker.js', default: './index.js' } }, {
    'index.js': "export const made = 'made for any host'\n",
    'node.js': "export const made = 'made for Node'\n",
    'worker.js': "export const made = 'made for a worker'\n",
  }),
}

let root: string

beforeAll(() => {
  // Inside the package, so that the app finds the packages of the repo.
  root = mkdtempSync(join(resolve(import.meta.dirname, '../..'), '.library-app-'))
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  // Its package.json makes it a package of its own: `@pyreon/zero` is installed in it.
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  symlinkSync(resolve(import.meta.dirname, '../..'), join(root, 'node_modules/@pyreon/zero'), 'dir')
})

beforeEach(() => rmSync(join(root, 'dist'), { recursive: true, force: true }))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const run = (zero: ZeroConfig, ssr: InlineConfig['ssr'], more: InlineConfig = {}): Promise<unknown> =>
  build({ cacheDir: testCacheDir(), configFile: false, root, logLevel: 'silent', ...(ssr && { ssr }), ...more, plugins: [pyreon(), zeroPlugin(zero)] })

function codeIn(folder: string): string {
  const dir = join(root, folder)

  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.js')).map((file) => readFileSync(join(dir, file), 'utf8')).join('\n')
}

/** The packages that the files of the server load from outside. */
const outside = (folder = 'dist/server'): string[] =>
  ['demo-ui', 'kept-out', 'no-extension', 'two-builds'].filter((name) => new RegExp(`from ?["']${name}["']`).test(codeIn(folder)))

const words = (html: string): string => html.replace(/<!--.*?-->/gs, '')
const PAGE = /<ul title="dark"><li[^>]*>a<\/li><li[^>]*>b<\/li><\/ul><b>kept word<\/b><i>made for Node<\/i>/

describe('zero build', () => {
  it('renders the library on the server, and leaves outside what the app says', async () => {
    await run({ mode: 'ssr', adapter: 'node' }, { external: ['kept-out'], noExternal: ['no-extension'] })
    expect(words(askBuiltServer(root))).toMatch(PAGE)
    expect(outside()).toEqual(['kept-out', 'two-builds'])
  }, 120_000)

  it('renders it into a static page', async () => {
    await run({ mode: 'ssg' }, { noExternal: ['no-extension'] })
    expect(words(readFileSync(join(root, 'dist/index.html'), 'utf8'))).toMatch(PAGE)
  }, 120_000)

  it('holds every package when the app says `noExternal: true`', async () => {
    await run({ mode: 'ssr', adapter: 'node' }, { noExternal: true })
    expect(words(askBuiltServer(root))).toMatch(PAGE)
    expect(outside()).toEqual([])
  }, 120_000)

  it('says that a host without `node_modules` gets every package', async () => {
    const said: string[] = []
    const customLogger = { ...createLogger('silent'), warn: (message: string) => void said.push(message) }
    await run({ mode: 'ssr', adapter: vercelAdapter({ runtime: 'edge' }) }, { external: ['kept-out'], noExternal: ['no-extension'] }, { customLogger })
    expect(said.filter((message) => message.includes('ssr.external'))).toEqual([
      '[Pyreon] Your Vite config has "kept-out" in `ssr.external`. The server bundle holds every package, because its host has no node_modules, so it holds "kept-out" too.',
    ])
    expect(outside()).toEqual([])
    expect(outside('dist/server-edge')).toEqual([])
  }, 120_000)

  // Vite writes into the config that it gets. The second bundle had what the first one left there.
  it('gives each of two bundles the packages for its own host', async () => {
    await run({ mode: 'ssr', adapter: vercelAdapter({ runtime: 'edge' }) }, { noExternal: ['no-extension'] })
    const made = (folder: string) => [...new Set(codeIn(folder).match(/made for [\w ]+/g))]
    expect([made('dist/server'), made('dist/server-edge')]).toEqual([['made for Node'], ['made for a worker']])
  }, 120_000)
})
