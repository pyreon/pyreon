/**
 * What the dev server of a compat app pre-bundles, for packages as they are
 * installed and written out there: linked by pnpm or Bun, linked from a
 * workspace, and with `exports` that lead nowhere on a server. An id that Vite
 * cannot resolve stops the whole server, so each shape starts a real one.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createLogger, createServer, type InlineConfig, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compatPackages } from '../compat-libraries'

const PACKAGES = join(import.meta.dirname, '../../../..')
const USES_REACT = "const React = require('react')\nexports.useState = React.useState\n"
// The layer's `useState` throws outside of a render, the fake `react` says what it is.
const WHICH = "const which = (m) => { const f = m.useState ?? m.default?.useState; try { return f() } catch (e) { return /Hook called outside/.test(e.message) ? 'layer' : e.message } }\n"

let folder = ''
let server: ViteDevServer | undefined
let warnings: string[] = []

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

const manifest = (name: string, more: object = {}): string =>
  JSON.stringify({ name, version: '1.0.0', peerDependencies: { react: '*' }, ...more })

const REACT = {
  'package.json': JSON.stringify({ name: 'react', version: '19.0.0', main: 'index.js' }),
  'index.js': "exports.useState = () => 'REAL'\n",
}

/** The files of one package, in `dir`. */
const at = (dir: string, files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([file, text]) => [`${dir}/${file}`, text]))

/** An app in `dir` that uses the layer, and has the given packages in its `package.json`. */
function app(dir: string, names: string[]): void {
  const dependencies = Object.fromEntries(['react', '@pyreon/react-compat', ...names].map((name) => [name, '*']))
  put(at(dir, { 'package.json': JSON.stringify({ name: 'app', type: 'module', dependencies }) }))
  mkdirSync(join(folder, dir, 'node_modules/@pyreon'), { recursive: true })
  for (const [name, from] of Object.entries({ 'react-compat': 'tools/react-compat', core: 'core/core' })) {
    symlinkSync(join(PACKAGES, from), join(folder, dir, 'node_modules/@pyreon', name))
  }
}

/** Starts the dev server of the app in `dir`; what it pre-bundled. */
async function start(dir: string, more: InlineConfig = {}): Promise<string[]> {
  const customLogger = createLogger('silent')
  customLogger.warn = (text) => void warnings.push(text)
  server = await createServer({
    root: join(folder, dir),
    configFile: false,
    customLogger,
    plugins: [pyreon({ compat: 'react' })],
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    ...more,
  })

  return Object.keys(server.environments.ssr.depsOptimizer?.metadata.optimized ?? {}).sort()
}

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-shapes-')))
  warnings = []
})

afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(folder, { recursive: true, force: true })
})

describe.each(['.pnpm', '.bun'])('packages linked from node_modules/%s', (store) => {
  it('finds the CommonJS library that another one brought along', async () => {
    const home = (name: string, version = '1.0.0'): string => `node_modules/${store}/${name}@${version}/node_modules/${name}`
    app('.', ['state-lib', 'other-lib'])
    put({
      ...at(home('react', '19.0.0'), REACT),
      ...at(home('state-lib'), {
        'package.json': manifest('state-lib', { type: 'module', exports: './index.js', dependencies: { shim: '*' } }),
        'index.js': "export { default as part } from 'shim/sub'\n",
      }),
      // Two versions of one library: each belongs to the package that asked for it.
      ...at(home('other-lib'), {
        'package.json': manifest('other-lib', { type: 'module', exports: './index.js', dependencies: { shim: '*' } }),
        'index.js': "export { default as part } from 'shim/sub'\n",
      }),
      ...at(home('shim'), { 'package.json': manifest('shim', { exports: { './sub': './sub.js' } }), 'sub.js': `${USES_REACT}exports.version = 1\n` }),
      ...at(home('shim', '2.0.0'), { 'package.json': manifest('shim', { exports: { './sub': './sub.js' } }), 'sub.js': `${USES_REACT}exports.version = 2\n` }),
      'page.js': `${WHICH}import { part as one } from 'state-lib'\nimport { part as two } from 'other-lib'\nexport const seen = [which(one), one.version, which(two), two.version]\n`,
    })
    for (const name of ['react', 'state-lib', 'other-lib']) link(`node_modules/${name}`, home(name, name === 'react' ? '19.0.0' : '1.0.0'))
    link(`node_modules/${store}/state-lib@1.0.0/node_modules/shim`, home('shim'))
    link(`node_modules/${store}/other-lib@1.0.0/node_modules/shim`, home('shim', '2.0.0'))
    for (const user of ['state-lib@1.0.0', 'other-lib@1.0.0', 'shim@1.0.0', 'shim@2.0.0']) {
      link(`node_modules/${store}/${user}/node_modules/react`, home('react', '19.0.0'))
    }

    expect(await start('.')).toEqual(['other-lib > shim/sub', 'state-lib > shim/sub'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toEqual(['layer', 1, 'layer', 2])
    expect(warnings).toEqual([])
  })
})

describe('a package of the workspace, outside of the app', () => {
  it.each([
    ['JavaScript', { main: './index.js' }, 'index.js'],
    ['TypeScript', { exports: './index.ts' }, 'index.ts'],
  ])('stays source in %s, and the library it brought along is found', async (_, more, file) => {
    app('apps/web', ['@acme/ui'])
    put({
      ...at('node_modules/react', REACT),
      ...at('packages/ui', {
        'package.json': manifest('@acme/ui', { ...more, dependencies: { shim: '*' } }),
        [file]: "export { useState } from 'react'\nexport { default as part } from 'shim'\nexport const text = 'before'\n",
      }),
      ...at('packages/ui/node_modules/shim', { 'package.json': manifest('shim', { main: 'index.js' }), 'index.js': USES_REACT }),
      'apps/web/page.js': `${WHICH}import * as ui from '@acme/ui'\nexport const seen = [which(ui), which(ui.part), ui.text]\n`,
    })
    link('apps/web/node_modules/@acme/ui', 'packages/ui')

    expect(await start('apps/web')).toEqual(['@acme/ui > shim'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toEqual(['layer', 'layer', 'before'])
    // An edit is seen: a pre-bundle would keep the old text, also after a restart.
    put({ [`packages/ui/${file}`]: "export { useState } from 'react'\nexport { default as part } from 'shim'\nexport const text = 'after'\n" })
    server!.environments.ssr.moduleGraph.invalidateAll()
    expect((await server!.ssrLoadModule('/page.js')).seen).toEqual(['layer', 'layer', 'after'])
    expect(warnings).toEqual([])
  })

  it('uses the layer in CommonJS, when the app asks Vite to pre-bundle it', async () => {
    app('apps/web', ['@acme/old'])
    put({
      ...at('node_modules/react', REACT),
      ...at('packages/old', { 'package.json': manifest('@acme/old', { main: './index.js' }), 'index.js': USES_REACT }),
      'apps/web/page.js': `${WHICH}import * as old from '@acme/old'\nexport const seen = which(old)\n`,
    })
    link('apps/web/node_modules/@acme/old', 'packages/old')

    expect(await start('apps/web', { ssr: { optimizeDeps: { include: ['@acme/old'] } } })).toEqual(['@acme/old'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toBe('layer')
  })
})

describe('an app whose `root` is a folder below its package.json', () => {
  it('finds its libraries', async () => {
    app('.', ['lib'])
    put({
      ...at('node_modules/react', REACT),
      ...at('node_modules/lib', { 'package.json': manifest('lib', { main: './index.js' }), 'index.js': USES_REACT }),
      'src/page.js': `${WHICH}import * as lib from 'lib'\nexport const seen = which(lib)\n`,
    })
    expect(await start('src')).toEqual(['lib'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toBe('layer')
  })

  it('finds a library above the folder that Vite runs in, with a relative root', () => {
    app('apps/web', ['lib'])
    put(at('node_modules/lib', { 'package.json': manifest('lib', { main: './index.js' }), 'index.js': USES_REACT }))
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(join(folder, 'apps/web'))
    try {
      expect(compatPackages('react', 'src').commonjs(['node'])).toEqual(['lib'])
    } finally {
      cwd.mockRestore()
    }
  })
})

describe('a CommonJS library with a path that leads nowhere on a server', () => {
  const sub = './sub.js'

  it.each<[shape: string, exports: unknown, found: string[]]>([
    ['types only', { './sub': sub, './types': { types: './index.d.ts' } }, []],
    ['null', { './sub': sub, './internal': null }, []],
    ['React Native only', { './sub': sub, './native': { 'react-native': './index.js' } }, []],
    ['browser only', { './sub': sub, './b': { browser: './index.js' } }, []],
    ['require only', { './sub': sub, './r': { require: './index.js' } }, []],
    ['main entry for require only', { '.': { require: './index.js' }, './sub': sub }, []],
    ['a stylesheet', { './sub': sub, './styles': './look.css' }, []],
    ['a file that is not there', { './sub': sub, './gone': './gone.js' }, []],
    ['a folder', { './sub': sub, './': './' }, []],
    ['a folder that names a file', { './sub': sub, './lib/': './index.js' }, []],
    ['a target that is a folder', { './sub': sub, './n': './dist' }, ['lib/n']],
    ['a target that is the package itself', { './sub': sub, './n': './' }, []],
    ['a target without ./', { './sub': sub, './n': 'index.js' }, []],
    ['a target that is a dot', { './sub': sub, './n': '.' }, []],
    ['a target from the root of the disk', { './sub': sub, './n': '/index.js' }, []],
    ['a target outside of the package', { './sub': sub, './n': './../lib/index.js' }, []],
    ['a target in node_modules', { './sub': sub, './n': './node_modules/x/index.js' }, []],
    ['a pattern', { './sub': sub, './x/*': './index.js' }, []],
    // As in Vite: a condition that holds and leads nowhere gives way to the next one.
    ['first condition that holds leads nowhere', { './sub': sub, './n': { node: { browser: './gone.js' }, default: './index.js' } }, ['lib/n']],
    ['null before the next condition', { './sub': sub, './n': { node: null, default: './index.js' } }, ['lib/n']],
    ['no condition that holds leads anywhere', { './sub': sub, './n': { node: { browser: './index.js' }, development: null } }, []],
    ['a file without its extension', { './sub': sub, './n': './index' }, ['lib/n']],
    ['conditions in conditions', { './sub': sub, './n': { browser: './gone.js', node: { types: './index.d.ts', default: './index.js' } } }, ['lib/n']],
    ['development only', { './sub': sub, './n': { development: './index.js' } }, ['lib/n']],
    ['production only', { './sub': sub, './n': { production: './index.js' } }, []],
    ['a list', { './sub': sub, './n': [{ browser: './gone.js' }, './index.js'] }, ['lib/n']],
  ])('%s', async (_, exports, found) => {
    app('.', ['lib'])
    put({
      ...at('node_modules/react', REACT),
      ...at('node_modules/lib', { 'package.json': manifest('lib', { exports }), 'index.js': USES_REACT, 'sub.js': USES_REACT, 'dist/index.js': USES_REACT, 'node_modules/x/index.js': USES_REACT, 'index.d.ts': 'export {}\n', 'look.css': 'a{}' }),
      'page.js': `${WHICH}import * as lib from 'lib/sub'\nexport const seen = which(lib)\n`,
    })
    expect(await start('.')).toEqual([...found, 'lib/sub'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toBe('layer')
    expect(warnings).toEqual([])
  })

  it.each<[shape: string, more: object, found: string[]]>([
    ['no entry', { types: './index.d.ts' }, []],
    ['exports for types', { exports: { types: './index.d.ts' }, main: './main.js' }, []],
    ['exports for require', { exports: { require: './main.js' } }, []],
    ['a stylesheet as main', { main: './look.css' }, []],
    ['a main that is not there', { main: './gone.js' }, []],
    ['exports of null, with a main', { exports: null, main: './main.js' }, []],
    ['a main without its extension', { main: 'main' }, ['lib']],
    ['a folder as main', { main: './dist' }, ['lib']],
    ['exports of one file', { exports: './main.js' }, ['lib']],
    ['exports of one file by condition', { exports: { types: './index.d.ts', default: './main.js' } }, ['lib']],
  ])('no paths, %s', async (_, more, found) => {
    app('.', ['lib'])
    put({
      ...at('node_modules/react', REACT),
      ...at('node_modules/lib', { 'package.json': manifest('lib', more), 'main.js': USES_REACT, 'dist/index.js': USES_REACT, 'index.d.ts': 'export {}\n', 'look.css': 'a{}' }),
      'page.js': `${WHICH}import * as lib from 'lib'\nexport const seen = which(lib)\n`,
      'own.js': 'export const seen = 1\n',
    })
    expect(await start('.')).toEqual(found)
    expect((await server!.ssrLoadModule(found.length ? '/page.js' : '/own.js')).seen).toBe(found.length ? 'layer' : 1)
    expect(warnings).toEqual([])
  })

  it('no paths, a main that is not there, beside an index.js', async () => {
    app('.', ['lib'])
    put({
      ...at('node_modules/react', REACT),
      ...at('node_modules/lib', { 'package.json': manifest('lib', { main: './gone.js' }), 'index.js': USES_REACT }),
      'page.js': `${WHICH}import * as lib from 'lib'\nexport const seen = which(lib)\n`,
    })
    expect(await start('.')).toEqual(['lib'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toBe('layer')
  })

  it('reads the packages when Vite runs in Bun', () => {
    app('.', ['esm', 'style'])
    put({
      ...at('node_modules/esm', { 'package.json': manifest('esm', { main: './index.mjs' }), 'index.mjs': '' }),
      ...at('node_modules/style', { 'package.json': manifest('style', { main: './look.css' }), 'look.css': '' }),
    })
    const read = `import { compatPackages } from ${JSON.stringify(join(import.meta.dirname, '../compat-libraries.ts'))}
console.log(JSON.stringify(compatPackages('react', process.cwd()).commonjs(['node'])))`
    expect(execFileSync('bun', ['-e', read], { cwd: folder, encoding: 'utf8' }).trim()).toBe('[]')
  })

  it("goes by the app's own conditions", async () => {
    app('.', ['lib'])
    put({
      ...at('node_modules/react', REACT),
      ...at('node_modules/lib', {
        'package.json': manifest('lib', { exports: { './sub': { special: './sub.js' }, './n': { node: './index.js' } } }),
        'index.js': USES_REACT,
        'sub.js': USES_REACT,
      }),
      'page.js': `${WHICH}import * as lib from 'lib/sub'\nexport const seen = which(lib)\n`,
    })
    expect(await start('.', { ssr: { resolve: { conditions: ['special'] } } })).toEqual(['lib/sub'])
    expect((await server!.ssrLoadModule('/page.js')).seen).toBe('layer')
  })
})
