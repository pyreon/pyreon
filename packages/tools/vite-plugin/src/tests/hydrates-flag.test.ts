/**
 * Which builds leave out the code that takes over data from a server
 * (`globalThis.__PYREON_HYDRATES__`, `hydrates-flag.ts`). Real builds of small
 * apps with `@pyreon/query`, from the files that are published: only those say
 * under which names the bundler lists what is in a chunk.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { SourceMap, type SourceMapping } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, type InlineConfig, type Plugin, type Rolldown } from 'vite'
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { HYDRATES_FLAG, mayHydrate } from '../hydrates-flag'
import pyreon from '../index'
import { packageNameOf } from '../pyreon-package-file'

const WORKSPACE = resolve(import.meta.dirname, '../../../..')
const PUBLISHED = ['core/core', 'core/reactivity', 'core/runtime-dom', 'core/server', 'core/router', 'core/head', 'core/runtime-server', 'core/sized-map', 'fundamentals/query']
/** The page's queue of a server's data: whoever takes it over reads this name. */
const QUEUE = '__PYREON_TRANSFER__'

let base: string
let apps = 0

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-hydrates-flag-')))
  const scope = join(base, 'node_modules/@pyreon')
  for (const path of PUBLISHED) {
    const from = join(WORKSPACE, path)
    const to = join(scope, path.split('/')[1]!)
    mkdirSync(to, { recursive: true })
    cpSync(join(from, 'package.json'), join(to, 'package.json'))
    cpSync(join(from, 'lib'), join(to, 'lib'), { recursive: true })
  }
  symlinkSync(realpathSync(join(WORKSPACE, 'fundamentals/query/node_modules/@tanstack')), join(base, 'node_modules/@tanstack'), 'dir')
})

afterAll(() => rmSync(base, { recursive: true, force: true }))

// A build takes it from here, and an app is built for production.
beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'))
afterEach(() => void vi.unstubAllEnvs())

const APP = `
  import { QueryClient, QueryClientProvider, useQuery } from '@pyreon/query'
  const client = new QueryClient()
  const Name = () => {
    const name = useQuery(() => ({ queryKey: ['name'], queryFn: () => fetch('/name').then((r) => r.text()) }))
    return <p>{() => name.data()}</p>
  }
  export const App = () => <QueryClientProvider client={client}><Name /></QueryClientProvider>
`

const MOUNT = "import { mount } from '@pyreon/runtime-dom'\nimport { App } from './app'\nmount(<App />, document.body)\n"
const HYDRATE = "import { hydrateRoot } from '@pyreon/runtime-dom'\nimport { App } from './app'\nhydrateRoot(document.body, <App />)\n"

interface Project {
  /** Beside `src/app.tsx`, which has the queries, and `src/main.tsx`, which mounts. */
  files?: Record<string, string>
  /** What package.json has beside the packages every one of these apps uses. */
  dependencies?: Record<string, string>
  vite?: InlineConfig
  before?: Plugin[]
  without?: boolean
}

async function chunksOf({ files, dependencies, vite, before, without }: Project = {}): Promise<Rolldown.OutputChunk[]> {
  const root = join(base, `app-${apps++}`)
  const all = {
    'package.json': JSON.stringify({ dependencies: { '@pyreon/core': '*', '@pyreon/runtime-dom': '*', '@pyreon/query': '*', ...dependencies } }),
    'src/app.tsx': APP,
    'src/main.tsx': MOUNT,
    ...files,
  }
  for (const [file, source] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    cacheDir: join(root, '.vite'),
    plugins: [before, without ? [] : pyreon(), vite?.plugins],
    ...(without && { oxc: { jsx: { runtime: 'automatic', importSource: '@pyreon/core' } } }),
    build: { write: false, ...vite?.build, rolldownOptions: { input: join(root, 'src/main.tsx'), ...vite?.build?.rolldownOptions } },
  })

  return [built].flat().flatMap((one) => ('output' in one ? one.output : [])).filter((file) => file.type === 'chunk')
}

const codeOf = async (project?: Project): Promise<string> => (await chunksOf(project)).map(({ code }) => code).join('\n')

describe('an app that only mounts', () => {
  it('does not carry the code that takes over data from a server', async () => {
    const code = await codeOf()

    expect(code).not.toContain(QUEUE)
    expect(code).not.toContain('__PYREON_HYDRATES__')
    // The rest of the client is there.
    expect(code).toContain('queryKey')
  })

  it('is smaller with a dependency that only its own developers build with a server', async () => {
    const code = await codeOf({
      dependencies: { buttons: '*' },
      files: { 'node_modules/buttons/package.json': '{ "peerDependencies": { "@pyreon/core": "*" }, "devDependencies": { "@pyreon/server": "*" } }' },
    })

    expect(code).not.toContain(QUEUE)
  })
})

describe('an app with hydrateRoot carries it, wherever the call is', () => {
  const cases: Record<string, Record<string, string>> = {
    'in its entry': { 'src/main.tsx': HYDRATE },
    'under another name': { 'src/main.tsx': HYDRATE.replace('{ hydrateRoot }', '{ hydrateRoot as takeOver }').replace('hydrateRoot(document', 'takeOver(document') },
    'as a member of the package': { 'src/main.tsx': HYDRATE.replace('{ hydrateRoot }', '* as dom').replace('hydrateRoot(document', 'dom.hydrateRoot(document') },
    'behind an `export *` of its own': {
      'src/dom.ts': "export * from '@pyreon/runtime-dom'\n",
      'src/main.tsx': HYDRATE.replace('@pyreon/runtime-dom', './dom'),
    },
    'only in a chunk that is loaded late': {
      'src/main.tsx': `${MOUNT}document.onclick = () => import('./late')\n`,
      'src/late.tsx': HYDRATE,
    },
    'in an island': {
      'src/main.tsx': `${MOUNT}import { hydrateIslands } from '@pyreon/server/client'\nhydrateIslands({ App: () => import('./app') })\n`,
    },
  }
  it.each(Object.entries(cases))('%s', async (_name, files) => {
    const code = await codeOf({ files })

    expect(code).toContain(QUEUE)
    // Answered, so the question itself costs such an app nothing.
    expect(code).not.toContain('__PYREON_HYDRATES__')
  })

  it('only in a second entry', async () => {
    const root = join(base, `app-${apps}`)
    const input = { main: join(root, 'src/main.tsx'), page: join(root, 'src/page.tsx') }

    expect(await codeOf({ files: { 'src/page.tsx': HYDRATE }, vite: { build: { rolldownOptions: { input } } } })).toContain(QUEUE)
  })
})

it('the source map finds what stands after the answer in its line', async () => {
  const [chunk] = await chunksOf({ vite: { build: { minify: false, sourcemap: true } } })
  const lines = chunk!.code.split('\n')
  const line = lines.findIndex((text) => text.includes('if (transferKey !== false)'))
  const root = join(base, `app-${apps - 1}`, 'dist/assets')
  const { originalSource, originalLine, originalColumn } = new SourceMap(JSON.parse(JSON.stringify(chunk!.map))).findEntry(line, lines[line]!.indexOf('transferKey')) as SourceMapping

  expect(readFileSync(resolve(root, originalSource), 'utf8').split('\n')[originalLine]!.slice(originalColumn)).toMatch(/^transferKey !== false/)
})

describe('an app with a server of Pyreon in its project carries it', () => {
  it.each(['@pyreon/server', '@pyreon/zero'])('%s in its package.json', async (name) => {
    expect(await codeOf({ dependencies: { [name]: '*' } })).toContain(QUEUE)
  })

  it('in the package.json of a package of the workspace that it uses through another one', async () => {
    const root = join(base, 'workspace')
    for (const [name, pkg] of Object.entries({ pages: '{ "dependencies": { "backend": "*" } }', backend: '{ "devDependencies": { "@pyreon/server": "*" } }' })) {
      mkdirSync(join(root, name), { recursive: true })
      writeFileSync(join(root, name, 'package.json'), pkg)
      // Where both the app and `pages` find it.
      symlinkSync(join(root, name), join(base, 'node_modules', name), 'dir')
    }

    expect(await codeOf({ dependencies: { pages: '*' } })).toContain(QUEUE)
  })

  it('or may have one: a package is not installed, or cannot be read', async () => {
    expect(await codeOf({ dependencies: { missing: '*' } })).toContain(QUEUE)
    expect(await codeOf({ dependencies: { broken: '*' }, files: { 'node_modules/broken/package.json': '{' } })).toContain(QUEUE)
  })

  it('every package of ours that brings a server is one of those names', () => {
    const brings = ['core', 'fundamentals', 'tools', 'ui', 'ui-system', 'zero', 'native']
      .flatMap((group) => (existsSync(join(WORKSPACE, group)) ? readdirSync(join(WORKSPACE, group)).map((name) => join(WORKSPACE, group, name, 'package.json')) : []))
      .filter((file) => existsSync(file))
      .map((file) => JSON.parse(readFileSync(file, 'utf8')) as { name: string; dependencies?: Record<string, string> })
      .filter(({ dependencies = {} }) => '@pyreon/server' in dependencies || '@pyreon/zero' in dependencies)
      .map(({ name }) => name)

    expect(brings).toContain('@pyreon/zero')
    expect(brings.filter((name) => !/^@pyreon\/zero\b/.test(name))).toEqual([])
  })
})

describe('a copy of Pyreon in the file of another package', () => {
  // A widget that takes over a page itself: built as a library, with all of Pyreon in one file.
  const WIDGET = "import { hydrateRoot } from '@pyreon/runtime-dom'\nimport { App } from './app'\nexport const start = (root) => hydrateRoot(root, <App />)\n"

  it.each([true, false])('keeps it (minified: %s)', async (minify) => {
    const [widget] = await chunksOf({ files: { 'src/main.tsx': WIDGET }, vite: { build: { minify, lib: { entry: 'src/main.tsx', formats: ['es'], fileName: 'widget' } } } })
    const files = {
      'node_modules/widget/package.json': '{ "name": "widget", "type": "module", "main": "index.js" }',
      'node_modules/widget/index.js': widget!.code,
      'src/main.tsx': `${MOUNT}import { start } from 'widget'\nstart(document.querySelector('aside'))\n`,
    }

    expect(widget!.code).toContain('__PYREON_HYDRATES__')
    expect(await codeOf({ files })).toContain(QUEUE)
  })
})

describe('in doubt it stays in', () => {
  const builds: Record<string, Project> = {
    'no minifier, which would take it out': { vite: { build: { minify: false } } },
    'more than one output': { vite: { build: { rolldownOptions: { output: [{ format: 'es' }, { format: 'es', entryFileNames: 'old/[name].js' }] } } } },
    'a config that leaves something to the browser': { vite: { build: { rolldownOptions: { external: ['https://cdn.example/x.js'] } } } },
    'a module federation': { vite: { plugins: [{ name: 'module-federation-vite' }] } },
  }
  it.each(Object.entries(builds))('%s', async (_name, project) => {
    const code = await codeOf(project)

    expect(code).toContain(QUEUE)
    expect(code).not.toContain('__PYREON_HYDRATES__')
  })

  it('a step before this one that changes the chunk', async () => {
    const wrap: Plugin = { name: 'wrap', enforce: 'pre', renderChunk: { order: 'pre', handler: (code) => ({ code: code.replaceAll(HYDRATES_FLAG, "globalThis['__PYREON_HYDRATES__']"), map: null }) } }

    expect(await codeOf({ before: [wrap] })).toContain(QUEUE)
  })

  it('a list that does not say what is in a chunk', () => {
    type Chunks = Parameters<typeof mayHydrate>[0]
    const chunks = (modules: Record<string, { renderedExports?: string[] }>): Chunks => ({ 'main.js': { modules } }) as unknown as Chunks
    const dom = '/app/node_modules/@pyreon/runtime-dom/lib/index.js'

    expect(mayHydrate(chunks({ [dom]: { renderedExports: ['mount'] } }))).toBe(false)
    expect(mayHydrate(chunks({ [dom.replaceAll('/', '\\')]: { renderedExports: ['mount'] } }))).toBe(false)
    // A bundler that gives none, for one module or for all.
    expect(mayHydrate(chunks({ [dom]: { renderedExports: ['mount'] }, '/app/src/app.tsx': {} }))).toBe(true)
    expect(mayHydrate(chunks({}))).toBe(true)
    // A copy of Pyreon that was bundled before, with names of its own.
    expect(mayHydrate(chunks({ '/app/vendor/pyreon.js': { renderedExports: ['a', 'mount'] } }))).toBe(true)
  })
})

it('a module without a file belongs to no package, wherever the build runs', () => {
  expect(packageNameOf(import.meta.filename)).toBe('@pyreon/vite-plugin')
  expect(packageNameOf('\0virtual:start')).toBe('')
})

describe('where the app is not known the name stays, and all works as before', () => {
  const builds: Record<string, Project> = {
    'a library': { vite: { build: { lib: { entry: 'src/main.tsx', formats: ['es'], fileName: 'x' } } } },
    'a build for a server': { vite: { build: { ssr: true } } },
    'an app without the plugin': { without: true },
  }
  it.each(Object.entries(builds))('%s', async (_name, project) => {
    const noExternal: Plugin = { name: 'inside', config: () => ({ ssr: { noExternal: true } }) }
    const code = await codeOf({ ...project, before: [noExternal] })

    expect(code).toContain('__PYREON_HYDRATES__')
    expect(code).toContain(QUEUE)
  })
})
