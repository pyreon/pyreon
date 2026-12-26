/**
 * A compat app with the REAL framework installed (it was moved over, or a
 * library brought it along) uses the layer only: on the server and in the
 * browser, in its own files and in the libraries it imports.
 *
 * Runs the real Vite on a project in a temporary folder whose `react` is a fake
 * that says so.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type InlineConfig, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compatPackages } from '../compat-libraries'

let root = ''
let server: ViteDevServer | undefined

function put(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
}

const library = (name: string, more: object): string =>
  JSON.stringify({ name, version: '1.0.0', peerDependencies: { react: '*' }, ...more })

const config = (): InlineConfig => ({
  root,
  configFile: false,
  logLevel: 'silent',
  plugins: [pyreon({ compat: 'react' })],
})

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-one-react-')))
  put({
    'package.json': JSON.stringify({
      name: 'moved-over',
      type: 'module',
      dependencies: { react: '*', 'esm-lib': '*', 'cjs-lib': '*', plain: '*', '@pyreon/react-compat': '*' },
    }),
    'src/page.js': [
      "import * as own from 'react'",
      "import * as esm from 'esm-lib'",
      "import * as cjs from 'cjs-lib'",
      "import plain from 'plain'",
      'export const seen = { own: which(own), esm: which(esm), deep: which(esm.deep), part: which(esm.part), cjs: which(cjs), plain }',
      "function which(m) { return (m.useState ?? m.default?.useState)?.() === 'REAL' ? 'real' : 'layer' }",
      '',
    ]
      .join('\n')
      // The layer's `useState` throws outside of a render: that is the layer.
      .replace("return (m.useState ?? m.default?.useState)?.() === 'REAL' ? 'real' : 'layer'", "const f = m.useState ?? m.default?.useState; if (!f) return 'none'; try { return f() === 'REAL' ? 'real' : '?' } catch (e) { return /Hook called outside/.test(e.message) ? 'layer' : e.message }"),
    'src/main.js': "import { seen } from './page.js'\nglobalThis.seen = seen\n",
    'index.html': '<script type="module" src="/src/main.js"></script>',
    'node_modules/react/package.json': JSON.stringify({ name: 'react', version: '19.0.0', main: 'index.js' }),
    'node_modules/react/index.js': "exports.version = 'the-real-react'\nexports.useState = () => 'REAL'\n",
    'node_modules/esm-lib/package.json': library('esm-lib', { type: 'module', exports: './index.js', dependencies: { 'deep-lib': '*', 'cjs-parts': '*' } }),
    'node_modules/esm-lib/index.js': "export { useState } from 'react'\nexport * as deep from 'deep-lib'\nexport { default as part } from 'cjs-parts/shim'\n",
    // As `use-sync-external-store` under SWR: CommonJS, imported by a path of its own, and not to be found from the app.
    'node_modules/esm-lib/node_modules/cjs-parts/package.json': library('cjs-parts', {
      exports: { '.': './index.js', './shim': { 'react-native': './native.js', default: './shim.js' }, './native.js': './native.js', './look.css': './look.css', './package.json': './package.json' },
    }),
    'node_modules/esm-lib/node_modules/cjs-parts/index.js': "module.exports = {}\n",
    'node_modules/esm-lib/node_modules/cjs-parts/shim.js': "const React = require('react')\nexports.useState = React.useState\n",
    'node_modules/esm-lib/node_modules/cjs-parts/native.js': "module.exports = require('not-installed-native')\n",
    'node_modules/deep-lib/package.json': library('deep-lib', { exports: { import: './index.mjs' } }),
    'node_modules/deep-lib/index.mjs': "export { useState } from 'react'\n",
    'node_modules/cjs-lib/package.json': library('cjs-lib', { main: 'index.js' }),
    'node_modules/cjs-lib/index.js': "const React = require('react')\nexports.useState = React.useState\n",
    'node_modules/plain/package.json': JSON.stringify({ name: 'plain', version: '1.0.0', main: 'index.js' }),
    'node_modules/plain/index.js': "module.exports = 'plain'\n",
  })
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  const packages = join(import.meta.dirname, '../../../..')
  for (const [name, dir] of Object.entries({ 'react-compat': 'tools/react-compat', core: 'core/core' })) {
    symlinkSync(join(packages, dir), join(root, 'node_modules/@pyreon', name))
  }
})

afterAll(async () => {
  await server?.close()
  rmSync(root, { recursive: true, force: true })
})

const LAYER = { own: 'layer', esm: 'layer', deep: 'layer', part: 'layer', cjs: 'layer', plain: 'plain' }

describe('a compat app with the real framework installed', () => {
  it('finds the framework, the libraries on top of it, and which of them are CommonJS', () => {
    const found = compatPackages('react', root)
    expect(found.noExternal.sort()).toEqual(['cjs-lib', 'cjs-parts', 'deep-lib', 'esm-lib', 'react', 'react-dom'])
    expect(found.commonjs(['node'])).toEqual(['esm-lib > cjs-parts', 'esm-lib > cjs-parts/shim', 'esm-lib > cjs-parts/native.js', 'cjs-lib'])
  })

  it('renders with the layer in the dev server', async () => {
    server = await createServer({ ...config(), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
    const { seen } = await server.ssrLoadModule('/src/page.js')
    expect(seen).toEqual(LAYER)
  })

  it('renders with the layer in a server build', async () => {
    await build({ ...config(), build: { ssr: 'src/page.js', outDir: 'out-server', minify: false } })
    // In a process of its own: this one has a copy of core already.
    const show = "const { seen } = await import('./out-server/page.js'); console.log(JSON.stringify(seen))"
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', show], { cwd: root, encoding: 'utf8' })
    expect(JSON.parse(out)).toEqual(LAYER)
  })

  it('ships no real framework to the browser', async () => {
    await build({ ...config(), build: { outDir: 'out-client', minify: false } })
    const dir = join(root, 'out-client/assets')
    const code = readdirSync(dir).map((file) => readFileSync(join(dir, file), 'utf8')).join('\n')
    expect(code).toContain('Hook called outside')
    expect(code).not.toContain('the-real-react')
  })
})
