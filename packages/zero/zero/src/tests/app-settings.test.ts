// @vitest-environment node
/**
 * `zero build` uses the app's Vite config for the server too: a page that needs
 * a setting is the same from the dev server, the browser build, a built server
 * and as a static file.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, type InlineConfig, resolveConfig } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { appSettingsPlugin, settingsForServer } from '../app-settings'
import { buildSsrBundle } from '../ssr-build-shared'
import { zeroPlugin } from '../vite-plugin'
import { askBuiltServer } from './built-server'
import { testCacheDir } from './vite-test-cache'

const pack = (dir: string, more: object, files: Record<string, string>): Record<string, string> => ({
  [`${dir}/package.json`]: JSON.stringify({ name: dir.split('/').at(-1), version: '1.0.0', type: 'module', exports: './index.js', ...more }),
  ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`${dir}/${file}`, text])),
})

/** One word for each setting. Without the setting it is another word, or the build or the page fails. */
const PAGE = `
import { word as alias } from '~/words'
import { word as paths } from '#lib/words'
import { word as extensions } from '../more'
import { word as dedupe } from 'needs-word'
import { word as conditions } from 'has-conditions'
import * as json from '../data.json'
import file from '../file.word'

const words = { alias, paths, extensions, dedupe, conditions, json: Object.keys(json).join(), file, define: __WORD__, side: __SIDE__, env: import.meta.env.WORD_ONE }

export default () => <ul>{Object.entries(words).map(([name, word]) => <li>{name + ': ' + word}</li>)}</ul>
`
const WORDS = [
  'alias: by alias',
  'paths: by tsconfig',
  'extensions: by extension',
  'dedupe: of the app',
  'conditions: by condition',
  'json: default',
  'file: https://files.example/assets/file.word',
  'define: by define',
  'side: of the server',
  'env: by prefix',
]

const FILES = {
  'app/package.json': JSON.stringify({ name: 'app', type: 'module', dependencies: { 'needs-word': '1', 'has-conditions': '1', 'some-word': '1', linked: '1' } }),
  'app/index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'app/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '#lib/*': ['./src/lib/*'] } }, include: ['src'] }),
  'app/.env': 'WORD_ONE=by prefix\n',
  'app/src/entry-client.ts': "import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n",
  'app/src/words.ts': "export const word = 'by alias'\n",
  'app/src/lib/words.ts': "export const word = 'by tsconfig'\n",
  'app/src/more.special.ts': "export const word = 'by extension'\n",
  'app/src/data.json': '{ "word": "by name" }',
  'app/src/file.word': 'a file',
  'app/src/routes/index.tsx': PAGE,
  ...pack('app/node_modules/some-word', {}, { 'index.js': "export const word = 'of the app'\n" }),
  ...pack('app/node_modules/needs-word', { dependencies: { 'some-word': '2' } }, { 'index.js': "export { word } from 'some-word'\n" }),
  ...pack('app/node_modules/needs-word/node_modules/some-word', { version: '2.0.0' }, { 'index.js': "export const word = 'of the library'\n" }),
  ...pack('app/node_modules/has-conditions', { exports: { special: './special.js', default: './index.js' } }, {
    'index.js': "export const word = 'without a condition'\n",
    'special.js': "export const word = 'by condition'\n",
  }),
  // It is found from the place of the link, and not from the real one.
  ...pack('linked', {}, { 'index.js': "export { word } from 'some-word'\n" }),
}

let folder: string
let root: string

beforeAll(() => {
  // Inside the package, so that the app finds the packages of the repo.
  folder = mkdtempSync(join(resolve(import.meta.dirname, '../..'), '.app-settings-'))
  root = join(folder, 'app')
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), text)
  }
  symlinkSync(join(folder, 'linked'), join(root, 'node_modules/linked'), 'dir')
  // Its package.json makes it a package of its own: `@pyreon/zero` is installed in it.
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  symlinkSync(resolve(import.meta.dirname, '../..'), join(root, 'node_modules/@pyreon/zero'), 'dir')
})
beforeEach(() => rmSync(join(root, 'dist'), { recursive: true, force: true }))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const config = (mode: 'ssr' | 'ssg'): InlineConfig => ({
  cacheDir: testCacheDir(),
  configFile: false,
  root,
  logLevel: 'silent',
  plugins: [pyreon(), zeroPlugin({ mode, ...(mode === 'ssr' && { adapter: 'node' }) })],
  assetsInclude: ['**/*.word'],
  build: { assetsInlineLimit: 0 },
  define: { __WORD__: JSON.stringify('by define') },
  envPrefix: ['VITE_', 'WORD_'],
  environments: { client: { define: { __SIDE__: JSON.stringify('of the browser') } }, ssr: { define: { __SIDE__: JSON.stringify('of the server') } } },
  experimental: { renderBuiltUrl: (file) => `https://files.example/${file.replace(/-[\w-]{8}\.word$/, '.word')}` },
  json: { namedExports: false },
  resolve: {
    alias: { '~': join(root, 'src') },
    conditions: ['special', 'module', 'browser', 'development|production'],
    dedupe: ['some-word'],
    extensions: ['.ts', '.tsx', '.js', '.mjs', '.json', '.special.ts'],
    tsconfigPaths: true,
  },
  ssr: { noExternal: ['needs-word', 'some-word', 'has-conditions'], resolve: { conditions: ['special'] } },
})

const wordsOf = (html: string): string[] => [...html.replace(/<!--.*?-->/gs, '').matchAll(/<li[^>]*>([^<]*)/g)].map(([, word]) => word!)

describe('the settings of an app', () => {
  it('count on a built server', async () => {
    await build(config('ssr'))
    expect(wordsOf(askBuiltServer(root))).toEqual(WORDS)
    // What the app says for one side stays there.
    const assets = join(root, 'dist/client/assets')
    const browser = readdirSync(assets).filter((file) => file.endsWith('.js')).map((file) => readFileSync(join(assets, file), 'utf8')).join('\n')
    expect(browser).toContain('of the browser')
    expect(browser).not.toContain('of the server')
  }, 120_000)

  it('count for the pages of a static site', async () => {
    await build(config('ssg'))
    expect(wordsOf(readFileSync(join(root, 'dist/index.html'), 'utf8'))).toEqual(WORDS)
  }, 120_000)

  // Not with a page: here the packages of the repo are links too, and each way to one would be a copy.
  it('count for a link that stays one', async () => {
    const outDir = join(folder, 'out')
    const entryPath = join(root, 'entry.js')
    writeFileSync(entryPath, "export { word } from 'linked'\n")
    const resolved = await resolveConfig(
      { configFile: false, root, logLevel: 'silent', plugins: [appSettingsPlugin()], resolve: { preserveSymlinks: true }, ssr: { noExternal: true } },
      'build',
    )
    await buildSsrBundle({ ...settingsForServer(resolved), root, entryPath, outDir, outputFilename: 'entry-server.mjs', envFlag: '__ZERO_TEST_APP_SETTINGS__', userConfig: {} })
    expect(((await import(pathToFileURL(join(outDir, 'entry-server.mjs')).href)) as { word: string }).word).toBe('of the app')
  }, 120_000)
})
