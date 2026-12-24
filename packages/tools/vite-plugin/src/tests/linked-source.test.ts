// Which file of a package an app reads. One that is linked from a workspace gives its source (its `bun` export), to the
// browser and to the server alike, built or not. An installed one gives the file for the place the code runs in, and never
// the one for the Bun runtime.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, createLogger, createServer, type InlineConfig, type Plugin, type Rollup, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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
  const exports = {
    '.': entry,
    './part': { bun: './src/part.ts' },
    './work': { bun: './src/work.ts', import: './dist/work.js' },
    './text': { bun: './src/text.txt', import: './dist/text.txt' },
  }
  write(linked, {
    'built/package.json': manifest('@acme/built', { exports }),
    'built/src/part.ts': `export const text: string = 'FILE part: src'\n`,
    'built/src/index.ts': `export const text: string = 'FILE built: src'\nexport const one = { from: 'src' }\nexport default 'the default'\n`,
    'built/src/work.ts': `const text: string = 'FILE work: src'\npostMessage(text)\n`,
    'built/src/text.txt': 'FILE text: src',
    'built/dist/index.js': `${says('built: dist')}export const one = { from: 'dist' }\n`,
    'built/dist/work.js': `postMessage('FILE work: dist')\n`,
    'built/dist/text.txt': 'FILE text: dist',
    'unbuilt/package.json': manifest('@acme/unbuilt', { exports, imports: { '#part': { bun: './src/part.ts', import: './dist/part.js' } } }),
    'unbuilt/src/index.ts': `import { part } from '#part'\nexport const text: string = part\n`,
    'unbuilt/src/part.ts': `export const part: string = 'FILE unbuilt: src'\n`,
    'no-source/package.json': manifest('@acme/no-source', { exports: { import: './dist/index.js' } }),
    'no-source/dist/index.js': says('no-source: dist'),
    'two/package.json': manifest('@acme/two', { exports: { bun: './src/index.ts', import: './dist/index.js', require: './dist/index.cjs' } }),
    'two/src/index.ts': `export const text: string = 'FILE two: src'\n`,
    'two/dist/index.js': says('two: import'),
    'two/dist/index.cjs': `exports.text = 'FILE two: require'\n`,
    'wild/package.json': manifest('@acme/wild', { exports: { './*': { bun: './src/*.ts', import: './dist/*.js' } } }),
    'wild/src/first.ts': says('first: src'),
    'wild/dist/built.js': says('built: dist'),
    'own/package.json': manifest('own', { exports: { './own.txt': { bun: './own.txt' } } }),
    'own/own.txt': 'FILE own: package',
    'deep/package.json': manifest('@acme/deep', { exports: { bun: './index.ts' } }),
    'deep/index.ts': `export { text } from 'needed'\n`,
    'deep/node_modules/needed/package.json': manifest('needed', { exports: './index.js' }),
    'deep/node_modules/needed/index.js': says('needed: import'),
    // Neither the pattern nor the name of another package is a file that is missing.
    'typo/package.json': manifest('@acme/typo', {
      exports: { '.': { bun: './src/indx.ts', import: './dist/index.js' }, './more/*': { bun: './more/*.ts', import: './dist/*.js' } },
      imports: { '#driver': { bun: 'bun:sqlite', default: 'two-runtimes' } },
    }),
    'typo/dist/index.js': says('typo: dist'),
    // `bun` is a choice of the runtime for all but `./part`, where it is the source.
    'runtimes/package.json': manifest('@acme/runtimes', {
      exports: {
        '.': { bun: './src/index.bun.js', node: './src/index.node.js', browser: './src/index.browser.js' },
        './*': { bun: './src/*.js', node: './dist/*.js', default: './dist/*.js' },
        './part': { bun: './src/part.js', import: './dist/part.js' },
        './only-node': { bun: './not-built.js', node: './src/index.node.js' },
      },
      imports: {
        '#db': { import: { bun: './own/db.bun.js', node: './own/db.node.js', browser: './own/db.browser.js' } },
        '#local': { bun: '@acme/built', default: './own/local.js' },
        '#driver': { bun: 'bun:sqlite', node: 'two-runtimes', browser: './own/local.js' },
        '#store': { bun: '@acme/built', node: '@acme/unbuilt', browser: '@acme/two' },
        '#same': '@acme/runtimes',
        '#own/*': { bun: './own/*.bun.js', node: './own/*.node.js', browser: './own/*.browser.js' },
        '#own/part': { bun: './own/part.js', import: './dist/part.js' },
        '#shop/*': { bun: '@acme/wild/*', default: '@acme/built/*' },
      },
    }),
    'runtimes/node_modules/two-runtimes/package.json': manifest('two-runtimes', { exports: { bun: './bun.js', node: './node.js' } }),
    'runtimes/node_modules/two-runtimes/node.js': says('two-runtimes: node'),
    // It gets a file for Node while the dev server runs.
    'splits/package.json': manifest('@acme/splits', { exports: { bun: './bun.js', default: './node.js' } }),
    'splits/bun.js': says('splits: bun'),
    'splits/node.js': says('splits: node'),
    'splits/other.js': says('splits: other'),
    ...Object.fromEntries(
      ['src/index.bun', 'src/index.node', 'src/index.browser', 'own/db.bun', 'own/db.node', 'own/db.browser', 'own/local', 'own/part', 'src/part', 'dist/part', 'src/work', 'dist/work'].map(
        (name) => [`runtimes/${name}.js`, says(name.replace(/.*\/(\w+)\.?/, '$1: '))],
      ),
    ),
  })
  write(app, {
    'package.json': manifest('app', {
      imports: { '#db': { bun: './db.bun.js', node: './db.node.js', default: './db.browser.js' }, '#log': { bun: './log.bun.js', default: './log.js' }, '#shop': '@acme/unbuilt', '#shop/*': '@acme/built/*' },
    }),
    ...Object.fromEntries(['db.bun', 'db.node', 'db.browser', 'log.bun', 'log'].map((name) => [`${name}.js`, says(name)])),
    'typo.js': `import { text as a } from '@acme/typo'\nimport { text as b } from './typo-again.js'\nimport { text as c } from '@acme/runtimes/only-node'\nconsole.log(a, b, c)\n`,
    'typo-again.js': `export { text } from '@acme/typo'\n`,
    'node_modules/with-browser/package.json': manifest('with-browser', { exports: { bun: './bun.js', browser: './browser.js', import: './import.js' } }),
    'node_modules/with-browser/bun.js': says('with-browser: bun'),
    'node_modules/with-browser/browser.js': says('with-browser: browser'),
    'node_modules/with-browser/import.js': says('with-browser: import'),
    'node_modules/no-browser/package.json': manifest('no-browser', { exports: { bun: './bun.js', import: './import.js' } }),
    'node_modules/no-browser/bun.js': says('no-browser: bun'),
    'node_modules/no-browser/import.js': says('no-browser: import'),
    'node_modules/two-runtimes/package.json': manifest('two-runtimes', { exports: { bun: './bun.js', node: './node.js', import: './import.js' } }),
    'node_modules/two-runtimes/bun.js': says('two-runtimes: bun'),
    'node_modules/two-runtimes/node.js': says('two-runtimes: node'),
    'node_modules/two-runtimes/import.js': says('two-runtimes: import'),
    'node_modules/only-bun/package.json': manifest('only-bun', { exports: { bun: './bun.js' } }),
    'node_modules/only-bun/bun.js': says('only-bun: bun'),
    'node_modules/uses-linked/package.json': manifest('uses-linked', { exports: './index.js' }),
    'node_modules/uses-linked/index.js': `import { one } from '@acme/built'\n${says('uses-linked: import')}export const used = one\n`,
    'node_modules/requires-linked/package.json': JSON.stringify({ name: 'requires-linked', version: '1.0.0', main: 'index.js' }),
    'node_modules/requires-linked/index.js': `exports.text = 'FILE requires-linked: require'\nconst built = require('@acme/built')\nexports.required = built.one\nexports.usual = (built.__esModule ? built : { default: built }).default\n`,
    'node_modules/uses-moved/package.json': manifest('uses-moved', { exports: './index.js' }),
    'node_modules/uses-moved/index.js': `export { text } from '@acme/moved'\n`,
    'moved.js': `export { text } from 'uses-moved'\n`,
    'node_modules/uses-node/package.json': manifest('uses-node', { exports: './index.js' }),
    'node_modules/uses-node/index.js': `export { sep as text } from 'path'\n`,
    'one.js': `export { one } from '@acme/built'\nexport { used } from 'uses-linked'\nexport { required, usual } from 'requires-linked'\n`,
    'required.js': `import { text } from '@acme/two'\nconsole.log(text, require('@acme/two').text)\n`,
    'own/own.txt': 'FILE own: text',
    'deep.js': `export { text } from '@acme/deep'\n`,
    'query.js': `import url from '@acme/built/text?url'\nconsole.log(url)\n`,
    'url.js': [
      `new Worker(new URL('@acme/built/work', import.meta.url), { type: 'module' })`,
      'console.log(new URL(`@acme/built/text`, import.meta.url), new URL("own/own.txt", import.meta.url))',
      `console.log(new URL(/* @vite-ignore */ '@acme/built/part', import.meta.url))`,
    ].join('\n'),
    'part.js': `import { text } from '@acme/built/part'\nconsole.log(text)\n`,
    'only-bun.js': `import { text } from 'only-bun'\nconsole.log(text)\n`,
    'answered.js': `import { text as a } from '@acme/built'\nimport { text as b } from 'with-browser/not-there'\nconsole.log(a, b)\n`,
    'linked.js': `import { text as a } from '@acme/built'\nimport { text as b } from '@acme/unbuilt'\nimport { text as c } from '@acme/no-source'\nconsole.log(a, b, c)\n`,
    'installed.js': `import { text as a } from 'with-browser'\nimport { text as b } from 'no-browser'\nimport { text as c } from 'two-runtimes'\nconsole.log(a, b, c)\n`,
    'worker.js': `import { text as a } from '@acme/built'\nimport { text as b } from 'with-browser'\npostMessage([a, b, new URL('@acme/built/text', import.meta.url).href])\n`,
    'page.js': `new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })\n`,
  })
  mkdirSync(join(app, 'node_modules/@acme'))
  for (const name of ['built', 'unbuilt', 'no-source', 'two', 'wild', 'deep', 'moved', 'typo', 'runtimes', 'splits']) symlinkSync(join(linked, name), join(app, 'node_modules/@acme', name), 'dir')
  mkdirSync(join(linked, 'runtimes/node_modules/@acme'))
  for (const name of ['built', 'unbuilt', 'two']) symlinkSync(join(linked, name), join(linked, 'runtimes/node_modules/@acme', name), 'dir')
  symlinkSync(join(linked, 'own'), join(app, 'node_modules/own'), 'dir')
})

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
    build: { write: false, assetsInlineLimit: 0, rollupOptions: { input: join(app, entry) }, ...config.build },
  })) as Rollup.RollupOutput

  return marksIn(output.map((file) => (file.type === 'chunk' ? file.code : Buffer.from(file.source).toString())).join('\n'))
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
    expect(await built('page.js')).toEqual(['built: src', 'text: src', 'with-browser: browser'])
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

  it('gives another file when the app names it in an alias', async () => {
    const alias = { '@acme/built': join(linked, 'built/dist/index.js') }
    expect(await built('linked.js', { ...SERVER, resolve: { alias } })).toEqual(['built: dist', 'no-source: dist', 'unbuilt: src'])
  })

  it('gives it to `require()` too, also when that has a built file of its own', async () => {
    expect(await built('required.js')).toEqual(['two: src'])
  })

  it('gives it to `new URL()`, for a worker and for any other file', async () => {
    expect(await built('url.js')).toEqual(['own: text', 'text: src', 'work: src'])
    await dev(app, {}, async ({ environments: { client } }) => {
      const code = (await client.transformRequest('/url.js'))?.code
      expect(code).toContain(`/@fs${join(linked, 'built/src/work.ts')}?worker_file`)
      expect(code).toContain(`/@fs${join(linked, 'built/src/text.txt')}`)
      expect(code).toContain(`'@acme/built/part'`)
    })
  })

  it('leaves `new URL()` as it is on a server', async () => {
    await dev(app, {}, async ({ environments: { ssr } }) => {
      expect((await ssr.transformRequest('/url.js'))?.code).toContain(`new URL('@acme/built/work', `)
    })
  })

  it('is one with `resolve.preserveSymlinks` too', async () => {
    const resolve = { preserveSymlinks: true }
    expect(await built('linked.js', { resolve })).toEqual(SOURCE)
    expect(await built('linked.js', { ...SERVER, resolve })).toEqual(SOURCE)
    expect(await built('query.js', { resolve })).toEqual(['text: src'])
    expect(await built('installed.js', { resolve })).toEqual(['no-browser: import', 'two-runtimes: import', 'with-browser: browser'])
  })

  it('gives a source file that is written while the dev server runs', async () => {
    // Without a watcher, Vite remembers no look-up. This one reports nothing by itself.
    const watch = { ignored: ['**'] }
    await dev(app, { server: { middlewareMode: true, hmr: false, ws: false, watch } }, async ({ environments: { client } }) => {
      const fileOf = async (id: string) => (await client.pluginContainer.resolveId(id, join(app, 'main.js')).catch(() => null))?.id
      expect(await fileOf('@acme/wild/first')).toBe(join(linked, 'wild/src/first.ts'))

      // Vite reports no new file outside its root.
      expect(await fileOf('@acme/wild/later')).toBeUndefined()
      write(linked, { 'wild/src/later.ts': says('later: src') })
      expect(await fileOf('@acme/wild/later')).toBe(join(linked, 'wild/src/later.ts'))

      // One that it does report, and that has a built file.
      expect(await fileOf('@acme/wild/built')).toBe(join(linked, 'wild/dist/built.js'))
      write(linked, { 'wild/src/built.ts': says('built: src') })
      await client.pluginContainer.watchChange(join(linked, 'wild/src/built.ts'), { event: 'create' })
      expect(await fileOf('@acme/wild/built')).toBe(join(linked, 'wild/src/built.ts'))
    })
  })

  // What the dev server bundles ahead reads the file that the app reads, so there is one copy.
  describe('that an installed package imports', () => {
    const include = ['uses-linked', 'requires-linked']

    it('stays outside the pre-bundle for the browser', async () => {
      await dev(app, { optimizeDeps: { noDiscovery: true, include } }, async ({ environments: { client } }) => {
        await client.depsOptimizer?.scanProcessing
        const deps = join(work, '.vite/deps')
        const code = readdirSync(deps).filter((file) => file.endsWith('.js')).map((file) => readFileSync(join(deps, file), 'utf8')).join('\n')
        expect(code).toContain('uses-linked: import')
        expect(marksIn(code)).toEqual(['requires-linked: require', 'uses-linked: import'])
        const urls = await Promise.all(['uses-linked.js', 'requires-linked.js'].map(async (file) => (await client.transformRequest(join(deps, file)))?.code))
        for (const text of urls) expect(text).toContain(`"/@fs${join(linked, 'built/src/index.ts')}"`)
        expect((await client.transformRequest('/linked.js'))?.code).toContain(`"/@fs${join(linked, 'built/src/index.ts')}"`)
      })
    })

    it('and on the server, where the code runs', async () => {
      await dev(app, { ssr: { noExternal: true, optimizeDeps: { include } } }, async (server) => {
        const { one, used, required, usual } = await server.ssrLoadModule('/one.js')
        expect(one).toEqual({ from: 'src' })
        expect(used).toBe(one)
        expect(required).toBe(one)
        expect(usual).toBe('the default')
      })
    })

    describe('is bundled ahead anew at the next start', () => {
      const link = join(app, 'node_modules/@acme/moved')

      /** `@acme/moved` as it is now: with its source in `src/<source>.ts`, or built only. */
      const moved = (source?: string) => {
        const entry = { ...(source ? { bun: `./src/${source}.ts` } : {}), import: './dist/index.js' }
        write(linked, { 'moved/package.json': manifest('@acme/moved', { exports: entry }), 'moved/dist/index.js': says('moved: dist') })
        if (source) write(linked, { [`moved/src/${source}.ts`]: says(`moved: ${source}`) })
      }

      /** A dev server that bundles `uses-moved` ahead, for the browser (`client`) or the server. */
      function devServer(name: 'client' | 'ssr', cache: string) {
        const cacheDir = join(work, `.vite-${cache}-${name}`)
        const deps = join(cacheDir, name === 'client' ? 'deps' : 'deps_ssr')
        const include = { [name]: ['uses-moved'] }
        const optimizeDeps = { noDiscovery: true, include: include.client ?? [] }
        const ssr = { noExternal: true, optimizeDeps: { include: include.ssr ?? [] } } as const
        // The browser keeps the module under its URL, which ends in Vite's hash.
        const start = async () => {
          let answer = { url: '', code: '' }
          await dev(app, { cacheDir, optimizeDeps, ssr }, async ({ environments: { [name]: side } }) => {
            const url = (await side.transformRequest('/moved.js'))?.code.match(/"(\/[^"]+uses-moved\.js[^"]*)"/)?.[1] ?? ''
            answer = { url, code: (await side.transformRequest(url))?.code ?? '' }
          })

          return answer
        }
        /** The next start takes what the last one bundled. */
        const isKept = async ({ url }: { url: string }) => {
          const file = join(deps, 'uses-moved.js')
          writeFileSync(file, `${readFileSync(file, 'utf8')}\n// kept`)
          expect(await start()).toEqual({ url, code: expect.stringContaining('// kept') })
        }

        return { start, isKept, answers: join(deps, 'pyreon-linked-source.json') }
      }

      it.each(['client', 'ssr'] as const)('when that import leads to another file: %s', async (name) => {
        const { start, isKept } = devServer(name, 'renamed')
        moved('old')
        const first = await start()
        expect(first.code).toContain('/moved/src/old.ts"')
        await isKept(first)

        moved('new')
        const renamed = await start()
        expect(renamed.code).toContain('/moved/src/new.ts"')
        expect(renamed.url).not.toBe(first.url)
        await isKept(renamed)
      })

      it.each(['client', 'ssr'] as const)('when the package gets a source, loses it, or is installed: %s', async (name) => {
        const { start, isKept } = devServer(name, 'source')
        moved()
        const without = await start()
        expect(without.code).toContain('moved: dist')
        await isKept(without)

        moved('old')
        const source = await start()
        expect(source.code).toContain('/moved/src/old.ts"')
        await isKept(source)

        moved()
        const lost = await start()
        expect(lost.code).toContain('moved: dist')
        await isKept(lost)

        moved('old')
        const back = await start()
        renameSync(link, `${link}-link`)
        write(link, { 'package.json': manifest('@acme/moved', { exports: './index.js' }), 'index.js': says('moved: installed') })
        const installed = await start()
        expect(installed.code).toContain('moved: installed')
        await isKept(installed)
        renameSync(link, `${link}-${name}`)
        renameSync(`${link}-link`, link)
        expect(new Set([without, source, lost, back, installed].map(({ url }) => url)).size).toBe(5)
      })

      it('when nobody can read what it holds', async () => {
        const { start, isKept, answers } = devServer('client', 'damaged')
        moved('old')
        let last = await start()
        const { key, answers: [answer] } = JSON.parse(readFileSync(answers, 'utf8'))
        const other = [{ key }, { key, answers: [null] }, { key, answers: [{}] }, { answers: [answer] }, { key: 'text', answers: [answer] }]
        for (const text of ['', '{"key":', 'null', ...other.map((value) => JSON.stringify(value))]) {
          writeFileSync(answers, text)
          const next = await start()
          expect(next.code, text).toContain('/moved/src/old.ts"')
          expect(next.url, text).not.toBe(last.url)
          await isKept(next)
          last = next
        }
      })
    })
  })

  it('is searched for the packages that it needs, before the first request', async () => {
    await dev(app, { optimizeDeps: { entries: ['deep.js'] } }, async ({ environments: { client } }) => {
      await client.depsOptimizer?.scanProcessing
      const { discovered = {}, optimized = {} } = client.depsOptimizer?.metadata ?? {}
      expect(Object.keys({ ...discovered, ...optimized })).toContain('needed')
    })
  })
})

describe('`bun` as the choice of a runtime', () => {
  /** Asks the dev server for the browser and for the server, which runs in Node. */
  const onBothSides = (use: (fileOf: (id: string, from: string) => Promise<string | undefined>, runtime: 'browser' | 'node') => Promise<void>) =>
    dev(app, { ssr: { noExternal: true } }, async ({ environments: { client, ssr } }) => {
      await use(async (id, from) => (await client.pluginContainer.resolveId(id, from))?.id, 'browser')
      await use(async (id, from) => (await ssr.pluginContainer.resolveId(id, from))?.id, 'node')
    })

  const inside = join(linked, 'runtimes/src/work.js')
  const main = join(app, 'main.js')

  it('is no source of a linked package: a `node` beside it says so', async () => {
    await onBothSides(async (fileOf, runtime) => {
      expect(await fileOf('@acme/runtimes', main)).toBe(join(linked, `runtimes/src/index.${runtime}.js`))
      expect(await fileOf('@acme/runtimes/work', main)).toBe(join(linked, 'runtimes/dist/work.js'))
      expect(await fileOf('#db', inside)).toBe(join(linked, `runtimes/own/db.${runtime}.js`))
      expect(await fileOf('#own/db', inside)).toBe(join(linked, `runtimes/own/db.${runtime}.js`))
      // The name of its own counts, not the pattern that fits too.
      expect(await fileOf('@acme/runtimes/part', main)).toBe(join(linked, 'runtimes/src/part.js'))
      expect(await fileOf('#own/part', inside)).toBe(join(linked, 'runtimes/own/part.js'))
    })
  })

  it('nor is it under a name that leads to another package: that one gives its own source, if it is linked', async () => {
    await onBothSides(async (fileOf, runtime) => {
      expect(await fileOf('#driver', inside)).toBe(join(linked, runtime === 'node' ? 'runtimes/node_modules/two-runtimes/node.js' : 'runtimes/own/local.js'))
      expect(await fileOf('#store', inside)).toBe(join(linked, runtime === 'node' ? 'unbuilt/src/index.ts' : 'two/src/index.ts'))
      expect(await fileOf('#same', inside)).toBe(join(linked, `runtimes/src/index.${runtime}.js`))
      expect(await fileOf('#local', inside)).toBe(join(linked, 'runtimes/own/local.js'))
      expect(await fileOf('#shop/part', inside)).toBe(join(linked, 'built/src/part.ts'))
      expect(await fileOf('#shop', main)).toBe(join(linked, 'unbuilt/src/index.ts'))
      expect(await fileOf('#shop/part', main)).toBe(join(linked, 'built/src/part.ts'))
    })
  })

  it('is no source of the app, which is not a linked package', async () => {
    await onBothSides(async (fileOf, runtime) => {
      expect(await fileOf('#db', main)).toBe(join(app, `db.${runtime}.js`))
      expect(await fileOf('#log', main)).toBe(join(app, 'log.js'))
    })
  })

  it('is one from the moment that the dev server sees the `node` beside it', async () => {
    const watch = { ignored: ['**'] }
    await dev(app, { server: { middlewareMode: true, hmr: false, ws: false, watch } }, async ({ environments: { client, ssr } }) => {
      const files = async () => Promise.all([client, ssr].map(async ({ pluginContainer }) => (await pluginContainer.resolveId('@acme/splits', main))?.id))
      expect(await files()).toEqual([join(linked, 'splits/bun.js'), join(linked, 'splits/bun.js')])
      write(linked, { 'splits/package.json': manifest('@acme/splits', { exports: { bun: './bun.js', node: './node.js', default: './other.js' } }) })
      for (const { pluginContainer } of [client, ssr]) await pluginContainer.watchChange(join(linked, 'splits/package.json'), { event: 'update' })
      expect(await files()).not.toContain(join(linked, 'splits/bun.js'))
    })
  })

  it('is what a server that runs in Bun takes', async () => {
    const resolve = { conditions: ['bun', 'module'] }
    const bun: Plugin = { name: 'bun', configEnvironment: () => ({ resolve }) }
    const files: (string | undefined)[] = []
    const asks: Plugin = {
      name: 'asks',
      async buildStart() {
        for (const id of ['@acme/runtimes', '#db', 'two-runtimes']) files.push((await this.resolve(id, join(app, 'main.js')))?.id)
      },
    }
    await built('part.js', { ...SERVER, plugins: [bun, asks] })
    expect(files).toEqual([join(linked, 'runtimes/src/index.bun.js'), join(app, 'db.bun.js'), join(app, 'node_modules/two-runtimes/bun.js')])
  })
})

it('a source file that a linked package names and does not have: the build takes the built one, and says so once', async () => {
  const warnings: string[] = []
  const customLogger = { ...createLogger('silent'), warn: (text: string) => warnings.push(text) }
  expect(await built('typo.js', { ...SERVER, logLevel: undefined, customLogger })).toEqual(['index: node', 'typo: dist'])
  expect(warnings).toEqual([expect.stringMatching(/\[Pyreon\] .*\/typo\/package\.json names .*\/typo\/src\/indx\.ts under "bun", and there is no such file/)])
})

describe('an installed package', () => {
  it('gives the browser its browser file, and the server the one for its runtime, or the one under `import`', async () => {
    expect(await built('installed.js')).toEqual(['no-browser: import', 'two-runtimes: import', 'with-browser: browser'])
    expect(await built('installed.js', SERVER)).toEqual(['no-browser: import', 'two-runtimes: node', 'with-browser: import'])
  })

  it('so does the dev server on the server side', async () => {
    await dev(app, { ssr: { noExternal: true } }, async ({ environments: { ssr } }) => {
      const files = await Promise.all(['two-runtimes', 'with-browser'].map((id) => ssr.pluginContainer.resolveId(id, join(app, 'installed.js'))))
      expect(files.map((file) => file?.id)).toEqual(['two-runtimes/node.js', 'with-browser/import.js'].map((file) => join(app, 'node_modules', file)))
    })
  })

  it('leaves nothing in the pre-bundle to ask again', async () => {
    const include = ['with-browser', 'uses-node']
    await dev(app, { optimizeDeps: { noDiscovery: true, include }, ssr: { noExternal: true, optimizeDeps: { include } } }, async ({ environments }) => {
      for (const { depsOptimizer } of [environments.client, environments.ssr]) await depsOptimizer?.scanProcessing
    })
    for (const deps of ['deps', 'deps_ssr']) {
      expect(readdirSync(join(work, '.vite', deps))).toContain('uses-node.js')
      expect(readdirSync(join(work, '.vite', deps))).not.toContain('pyreon-linked-source.json')
    }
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
