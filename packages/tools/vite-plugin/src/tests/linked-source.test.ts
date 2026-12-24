// Which file of a package a server bundle holds. One that is linked from a workspace gives its source (its `bun` export), built
// or not, as it does to the browser. An installed one gives the file for the runtime of the server, and never the one for Bun.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, type InlineConfig, type Plugin, type Rollup } from 'vite'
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
  const exports = { '.': { bun: './src/index.ts', import: './dist/index.js' }, './part': { bun: './src/part.ts' } }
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
    'two/package.json': manifest('@acme/two', { exports: { bun: './src/index.ts', import: './dist/index.js', require: './dist/index.cjs' } }),
    'two/src/index.ts': `export const text: string = 'FILE two: src'\n`,
    'two/dist/index.js': says('two: import'),
    'two/dist/index.cjs': `exports.text = 'FILE two: require'\n`,
    'wild/package.json': manifest('@acme/wild', { exports: { './*': { bun: './src/*.ts', import: './dist/*.js' } } }),
    'wild/dist/built.js': says('built: dist'),
  })
  write(app, {
    'package.json': manifest('app', {}),
    'node_modules/two-runtimes/package.json': manifest('two-runtimes', { exports: { bun: './bun.js', node: './node.js' } }),
    'node_modules/two-runtimes/bun.js': says('two-runtimes: bun'),
    'node_modules/two-runtimes/node.js': says('two-runtimes: node'),
    'node_modules/with-browser/package.json': manifest('with-browser', { exports: { bun: './bun.js', browser: './browser.js', import: './import.js' } }),
    'node_modules/with-browser/bun.js': says('with-browser: bun'),
    'node_modules/with-browser/browser.js': says('with-browser: browser'),
    'node_modules/with-browser/import.js': says('with-browser: import'),
    'node_modules/only-bun/package.json': manifest('only-bun', { exports: { bun: './bun.js' } }),
    'node_modules/only-bun/bun.js': says('only-bun: bun'),
    'required.js': `import { text } from '@acme/two'\nconsole.log(text, require('@acme/two').text)\n`,
    'part.js': `import { text } from '@acme/built/part'\nconsole.log(text)\n`,
    'only-bun.js': `import { text } from 'only-bun'\nconsole.log(text)\n`,
    'answered.js': `import { text as a } from '@acme/built'\nimport { text as b } from 'with-browser/not-there'\nconsole.log(a, b)\n`,
    'linked.js': `import { text as a } from '@acme/built'\nimport { text as b } from '@acme/unbuilt'\nimport { text as c } from '@acme/no-source'\nconsole.log(a, b, c)\n`,
    'installed.js': `import { text as a } from 'with-browser'\nimport { text as b } from 'two-runtimes'\nconsole.log(a, b)\n`,
  })
  mkdirSync(join(app, 'node_modules/@acme'))
  for (const name of ['built', 'unbuilt', 'no-source', 'two', 'wild']) symlinkSync(join(linked, name), join(app, 'node_modules/@acme', name), 'dir')
})

afterAll(() => rmSync(work, { recursive: true, force: true }))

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
  const code = output.map((file) => (file.type === 'chunk' ? file.code : '')).join('\n')

  return [...new Set(code.match(/(?<=FILE )[\w-]+: \w+/g) ?? [])].sort()
}

const SERVER = { build: { ssr: true }, ssr: { noExternal: true } } as const

/** What `use` gets is the look-up of a server build: the file that an import in the app leads to. */
async function lookUp(root: string, use: (fileOf: (id: string) => Promise<string | undefined>, context: Rollup.PluginContext) => Promise<void>): Promise<void> {
  const asks: Plugin = {
    name: 'asks',
    async buildStart() {
      await use(async (id) => (await this.resolve(id, join(root, 'main.js')).catch(() => null))?.id, this)
    },
  }
  await built('part.js', { ...SERVER, root, plugins: [asks] })
}

describe('a linked package', () => {
  const SOURCE = ['built: src', 'no-source: dist', 'unbuilt: src']

  it('gives its source to the browser and to the server', async () => {
    expect(await built('linked.js')).toEqual(SOURCE)
    expect(await built('linked.js', SERVER)).toEqual(SOURCE)
  })

  it('gives a path that it exports for its source only', async () => {
    expect(await built('part.js', SERVER)).toEqual(['part: src'])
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
    expect(await built('answered.js', { ...SERVER, plugins: [other] })).toEqual(['other: file'])
  })

  it('gives another file when the app names it in an alias', async () => {
    const alias = { '@acme/built': join(linked, 'built/dist/index.js') }
    expect(await built('linked.js', { ...SERVER, resolve: { alias } })).toEqual(['built: dist', 'no-source: dist', 'unbuilt: src'])
  })

  it('gives it to `require()` too, also when that has a built file of its own', async () => {
    expect(await built('required.js', SERVER)).toEqual(['two: src'])
  })

  it('is one with `resolve.preserveSymlinks` too', async () => {
    const resolve = { preserveSymlinks: true }
    expect(await built('linked.js', { ...SERVER, resolve })).toEqual(SOURCE)
    expect(await built('installed.js', { ...SERVER, resolve })).toEqual(['two-runtimes: node', 'with-browser: import'])
  })

  it('gives a source file that is written during a build that watches', async () => {
    const [later, source] = ['later', 'built'].map((name) => join(linked, `wild/src/${name}.ts`))
    await lookUp(app, async (fileOf, context) => {
      expect(await fileOf('@acme/wild/later')).toBeUndefined()
      write(linked, { 'wild/src/later.ts': says('later: src') })
      expect(await fileOf('@acme/wild/later')).toBe(later)

      expect(await fileOf('@acme/wild/built')).toBe(join(linked, 'wild/dist/built.js'))
      write(linked, { 'wild/src/built.ts': says('built: src') })
      const plugin = context.environment.plugins.find(({ name }) => name === 'pyreon') as { watchChange(id: string, change: { event: 'create' }): void }
      plugin.watchChange(source!, { event: 'create' })
      expect(await fileOf('@acme/wild/built')).toBe(source)
    })
  })
})

describe('an installed package', () => {
  it('gives the server the file for its runtime, or the one under `import`', async () => {
    expect(await built('installed.js', SERVER)).toEqual(['two-runtimes: node', 'with-browser: import'])
  })

  it('that has a file for Bun only stops the build', async () => {
    await expect(built('only-bun.js', SERVER)).rejects.toThrow(/only-bun/)
  })
})

it('a server bundle of this repository reads the source of the framework', async () => {
  await lookUp(join(REPO, 'packages/tools/vite-plugin'), async (fileOf) => {
    expect(await fileOf('@pyreon/reactivity')).toBe(join(REPO, 'packages/core/reactivity/src/index.ts'))
  })
})
