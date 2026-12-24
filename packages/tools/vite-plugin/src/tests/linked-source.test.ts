// Which file of a package an app reads. One that is linked from a workspace gives its source (its `bun` export), to the
// browser and to the server alike, built or not. An installed one gives the file for the place the code runs in, and never
// the one for the Bun runtime.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, createServer, type InlineConfig, type Plugin, type Rollup, type ViteDevServer } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import pyreon from '../index'

const REPO = resolve(import.meta.dirname, '../../../../..')
const work = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-linked-source-')))
const app = join(work, 'app')
const linked = join(work, 'packages')

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}

const manifest = (name: string, fields: object): string => JSON.stringify({ name, version: '1.0.0', type: 'module', ...fields })
const says = (text: string): string => `export const text = 'FILE ${text}'\n`

beforeAll(() => {
  const entry = { bun: './src/index.ts', import: './dist/index.js' }
  const exports = { '.': entry, './part': { bun: './src/part.ts' } }
  write(linked, {
    'built/package.json': manifest('@acme/built', { exports }),
    'built/src/part.ts': `export const text: string = 'FILE part: src'\n`,
    'built/src/index.ts': `export const text: string = 'FILE built: src'\n`,
    'built/dist/index.js': says('built: dist'),
    'unbuilt/package.json': manifest('@acme/unbuilt', { exports, imports: { '#part': { bun: './src/part.ts', import: './dist/part.js' } } }),
    'unbuilt/src/index.ts': `import { part } from '#part'\nexport const text: string = part\n`,
    'unbuilt/src/part.ts': `export const part: string = 'FILE unbuilt: src'\n`,
    'no-source/package.json': manifest('@acme/no-source', { exports: { import: './dist/index.js' } }),
    'no-source/dist/index.js': says('no-source: dist'),
  })
  write(app, {
    'package.json': manifest('app', {}),
    'node_modules/with-browser/package.json': manifest('with-browser', { exports: { bun: './bun.js', browser: './browser.js', import: './import.js' } }),
    'node_modules/with-browser/bun.js': says('with-browser: bun'),
    'node_modules/with-browser/browser.js': says('with-browser: browser'),
    'node_modules/with-browser/import.js': says('with-browser: import'),
    'node_modules/no-browser/package.json': manifest('no-browser', { exports: { bun: './bun.js', import: './import.js' } }),
    'node_modules/no-browser/bun.js': says('no-browser: bun'),
    'node_modules/no-browser/import.js': says('no-browser: import'),
    'node_modules/only-bun/package.json': manifest('only-bun', { exports: { bun: './bun.js' } }),
    'node_modules/only-bun/bun.js': says('only-bun: bun'),
    'part.js': `import { text } from '@acme/built/part'\nconsole.log(text)\n`,
    'only-bun.js': `import { text } from 'only-bun'\nconsole.log(text)\n`,
    'answered.js': `import { text as a } from '@acme/built'\nimport { text as b } from 'with-browser/not-there'\nconsole.log(a, b)\n`,
    'linked.js': `import { text as a } from '@acme/built'\nimport { text as b } from '@acme/unbuilt'\nimport { text as c } from '@acme/no-source'\nconsole.log(a, b, c)\n`,
    'installed.js': `import { text as a } from 'with-browser'\nimport { text as b } from 'no-browser'\nconsole.log(a, b)\n`,
    'worker.js': `import { text as a } from '@acme/built'\nimport { text as b } from 'with-browser'\npostMessage([a, b])\n`,
    'page.js': `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })\n`,
  })
  mkdirSync(join(app, 'node_modules/@acme'))
  for (const name of ['built', 'unbuilt', 'no-source']) symlinkSync(join(linked, name), join(app, 'node_modules/@acme', name), 'dir')
})

afterEach(() => vi.unstubAllEnvs())
afterAll(() => rmSync(work, { recursive: true, force: true }))

const marksIn = (code: string): string[] => [...new Set(code.match(/(?<=FILE )[\w-]+: \w+/g) ?? [])].sort()

/** The files whose text a build of `entry` holds. */
async function built(entry: string, { plugins = [], ...config }: InlineConfig = {}): Promise<string[]> {
  const { output } = (await build({
    root: app,
    configFile: false,
    logLevel: 'silent',
    ...config,
    plugins: [pyreon(), ...plugins],
    build: { write: false, rollupOptions: { input: join(app, entry) }, ...config.build },
  })) as Rollup.RollupOutput

  return marksIn(output.map((file) => (file.type === 'chunk' ? file.code : String(file.source))).join('\n'))
}

const SERVER = { build: { ssr: true }, ssr: { noExternal: true } } as const

async function dev(root: string, config: InlineConfig, use: (server: ViteDevServer) => Promise<void>): Promise<void> {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    cacheDir: join(work, '.vite'),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    plugins: [pyreon()],
    ...config,
  })
  try {
    await use(server)
  } finally {
    await server.close()
  }
}

describe('a linked package', () => {
  const SOURCE = ['built: src', 'no-source: dist', 'unbuilt: src']

  it('gives its source to the browser and to the server', async () => {
    expect(await built('linked.js')).toEqual(SOURCE)
    expect(await built('linked.js', SERVER)).toEqual(SOURCE)
  })

  it('so does the dev server, on both sides', async () => {
    await dev(app, {}, async ({ environments }) => {
      for (const { pluginContainer } of [environments.client, environments.ssr]) {
        const fileOf = async (id: string, from = join(app, 'linked.js')) => (await pluginContainer.resolveId(id, from))?.id
        expect(await fileOf('@acme/built')).toBe(join(linked, 'built/src/index.ts'))
        expect(await fileOf('@acme/unbuilt')).toBe(join(linked, 'unbuilt/src/index.ts'))
        expect(await fileOf('#part', join(linked, 'unbuilt/src/index.ts'))).toBe(join(linked, 'unbuilt/src/part.ts'))
        expect(await fileOf('@acme/no-source')).toBe(join(linked, 'no-source/dist/index.js'))
      }
    })
  })

  it('so does the dev server when the app lists the package in `optimizeDeps.include`', async () => {
    await dev(app, { optimizeDeps: { noDiscovery: true, include: ['@acme/built'] } }, async ({ environments: { client } }) => {
      await client.depsOptimizer?.scanProcessing
      expect(readdirSync(join(work, '.vite/deps'))).toContain('@acme_built.js')
      expect((await client.pluginContainer.resolveId('@acme/built', join(app, 'linked.js')))?.id).toBe(join(linked, 'built/src/index.ts'))
    })
  })

  it('gives it to a web worker, which has a bundle of its own', async () => {
    expect(await built('page.js')).toEqual(['built: src', 'with-browser: browser'])
  })

  it('gives a path that it exports for its source only', async () => {
    expect(await built('part.js')).toEqual(['part: src'])
  })

  it('stays outside a server bundle when the app says so, by name or by file', async () => {
    const byName = { build: { ssr: true }, ssr: { external: ['@acme/built', '@acme/no-source'] } }
    expect(await built('linked.js', byName)).toEqual(['unbuilt: src'])
    const byFile = { build: { ssr: true, rollupOptions: { input: join(app, 'linked.js'), external: [/\/built\/dist\/index\.js$/] } } }
    expect(await built('linked.js', byFile)).toEqual(['no-source: dist', 'unbuilt: src'])
  })

  it("is another plugin's to answer first", async () => {
    const other: Plugin = {
      name: 'other',
      enforce: 'pre',
      resolveId: (id) => (id === '@acme/built' || id === 'with-browser/not-there' ? '\0other' : null),
      load: (id) => (id === '\0other' ? says('other: file') : null),
    }
    expect(await built('answered.js', { plugins: [other] })).toEqual(['other: file'])
  })

  it('gives its built files with PYREON_DISABLE_LINKED_SOURCE', async () => {
    vi.stubEnv('PYREON_DISABLE_LINKED_SOURCE', '1')
    await dev(app, {}, async ({ environments }) => {
      expect((await environments.client.pluginContainer.resolveId('@acme/built', join(app, 'linked.js')))?.id).toBe(join(linked, 'built/dist/index.js'))
    })
  })
})

describe('an installed package', () => {
  it('gives the browser its browser file, and the server the one for `import`', async () => {
    expect(await built('installed.js')).toEqual(['no-browser: import', 'with-browser: browser'])
    expect(await built('installed.js', SERVER)).toEqual(['no-browser: import', 'with-browser: import'])
  })

  it('that has a file for Bun only stops the build', async () => {
    await expect(built('only-bun.js')).rejects.toThrow(/only-bun/)
  })

  it('so do the dev server and what it bundles before the first request', async () => {
    const include = ['with-browser', 'no-browser']
    await dev(app, { optimizeDeps: { noDiscovery: true, include } }, async ({ environments: { client } }) => {
      await client.depsOptimizer?.scanProcessing
      const deps = join(work, '.vite/deps')
      const code = readdirSync(deps).filter((file) => file.endsWith('.js')).map((file) => readFileSync(join(deps, file), 'utf8')).join('\n')
      expect(marksIn(code)).toEqual(['no-browser: import', 'with-browser: browser'])
    })
    await dev(app, { optimizeDeps: { exclude: include } }, async ({ environments: { client } }) => {
      expect((await client.pluginContainer.resolveId('with-browser', join(app, 'installed.js')))?.id).toMatch(/with-browser\/browser\.js/)
    })
  })
})

describe('an app of this repository reads the source of the framework', () => {
  it('on both sides', async () => {
    const root = join(REPO, 'packages/tools/vite-plugin')
    await dev(root, {}, async ({ environments }) => {
      for (const { pluginContainer } of [environments.client, environments.ssr]) {
        const found = await pluginContainer.resolveId('@pyreon/reactivity', join(root, 'main.js'))
        expect(found?.id).toBe(join(REPO, 'packages/core/reactivity/src/index.ts'))
      }
    })
  })

  it('and of a compat package behind its alias', async () => {
    const root = join(REPO, 'examples/compat/react')
    await dev(root, { plugins: [pyreon({ compat: 'react' })] }, async ({ environments: { client } }) => {
      const found = await client.pluginContainer.resolveId('react', join(root, 'src/main.tsx'))
      expect(found?.id).toBe(join(REPO, 'packages/tools/react-compat/src/index.ts'))
    })
  })
})
