// @vitest-environment node
/**
 * The server build of `zero build` finds the files of an app as the browser
 * build does: by the aliases of its Vite config, by the paths of its tsconfig,
 * and through a link that stays one (`resolve.preserveSymlinks`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, type InlineConfig, resolveConfig } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { _appResolve, settingsForServer } from '../app-settings'
import { buildSsrBundle } from '../ssr-build-shared'
import { zeroPlugin } from '../vite-plugin'
import { testCacheDir } from './vite-test-cache'

const FILES = {
  'app/package.json': JSON.stringify({ name: 'app', type: 'module', dependencies: { linked: '1', words: '1' } }),
  'app/index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'app/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '#lib/*': ['./src/lib/*'] } }, include: ['src'] }),
  'app/src/entry-client.ts': "import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n",
  'app/src/text.ts': "export const text = 'by alias'\n",
  'app/src/lib/text.ts': "export const text = 'by tsconfig'\n",
  'app/src/routes/alias.tsx': "import { text } from '~/text'\nexport default () => <p>{text}</p>\n",
  'app/src/routes/paths.tsx': "import { text } from '#lib/text'\nexport default () => <p>{text}</p>\n",
  // Only the app has `words`: it is found from the place of the link, and not from the real one.
  'app/node_modules/words/package.json': JSON.stringify({ name: 'words', version: '1.0.0', type: 'module', exports: './index.js' }),
  'app/node_modules/words/index.js': "export const word = 'by link'\n",
  'linked/package.json': JSON.stringify({ name: 'linked', version: '1.0.0', type: 'module', exports: './index.js' }),
  'linked/index.js': "import { word } from 'words'\nexport const text = word\n",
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
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const config = (mode: 'ssr' | 'ssg', more: InlineConfig['resolve']): InlineConfig => ({
  cacheDir: testCacheDir(),
  configFile: false,
  root,
  logLevel: 'silent',
  resolve: { alias: { '~': join(root, 'src') }, tsconfigPaths: true, ...more },
  plugins: [pyreon(), zeroPlugin({ mode })],
})

describe('the files of an app in the build for a server', () => {
  it('are found for the pages of a static site', async () => {
    await build(config('ssg', {}))
    const page = (name: string): string => readFileSync(join(root, 'dist', name, 'index.html'), 'utf8')
    expect(page('alias')).toContain('<p>by alias</p>')
    expect(page('paths')).toContain('<p>by tsconfig</p>')
  }, 120_000)

  it('are found for a server', async () => {
    await expect(build(config('ssr', {}))).resolves.toBeDefined()
  }, 120_000)

  // Not with the pages: here the packages of the repo are links too, and each way to one would be a copy.
  it('are found through a link that stays one', async () => {
    const outDir = join(folder, 'out')
    const entryPath = join(root, 'entry.js')
    writeFileSync(entryPath, "export { text } from 'linked'\n")
    const { resolve: own } = settingsForServer(await resolveConfig(config('ssr', { preserveSymlinks: true }), 'build'), undefined)
    await buildSsrBundle({ root, entryPath, outDir, outputFilename: 'entry-server.mjs', envFlag: '__ZERO_TEST_APP_SETTINGS__', userConfig: {}, resolve: own })
    expect(((await import(pathToFileURL(join(outDir, 'entry-server.mjs')).href)) as { text: string }).text).toBe('by link')
  }, 120_000)
})

describe('_appResolve', () => {
  it('takes what says where the files are, and not the conditions of the browser', async () => {
    const resolved = await resolveConfig(config('ssr', { conditions: ['mine'], preserveSymlinks: true }), 'build')
    const { alias, ...more } = _appResolve(resolved)
    expect(more).toEqual({ preserveSymlinks: true, tsconfigPaths: true })
    expect(alias).toContainEqual({ find: '~', replacement: join(root, 'src') })
  })

  it('takes nothing from a config without `resolve`', () => {
    expect(_appResolve({})).toEqual({})
  })
})
