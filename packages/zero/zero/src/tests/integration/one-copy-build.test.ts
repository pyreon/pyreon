/**
 * A server holds one copy of each `@pyreon/*` package, whether the app lists
 * `@pyreon/server` and `@pyreon/runtime-server` or finds them through zero. Two
 * copies of one package (an entry from `lib`, a subpath from `src`) each have a
 * state of their own: what one writes, the other does not see. Real builds, and
 * the BUILT handler answers.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type Plugin, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cloudflareAdapter, denoAdapter, netlifyAdapter, vercelAdapter } from '../../adapters'
import { EDGE_SERVER_SUBDIR } from '../../adapters/contract'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const ZERO = resolve(import.meta.dirname, '../../..')
const LISTED = resolve(import.meta.dirname, '.tmp-fixture-one-copy')
const PROJECT = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-zero-one-copy-')))
const STRICT = join(PROJECT, 'apps/site')
const EDGE = join(PROJECT, 'apps/edge')
const BY_ZERO = ['server', 'runtime-server']
const own = (name: string) => join(PROJECT, 'apps/own', name)
const ownCopy = (name: string) => join(own(name), 'node_modules/@pyreon', name)

/** Two late parts and a fallback, each with a `<title>`: the last one of the page counts. */
const LATE = `import { h, Suspense } from '@pyreon/core'
import { useHead } from '@pyreon/head'

const part = (name: string, ms: number) => async () => {
  await new Promise((done) => setTimeout(done, ms))
  return h(() => (useHead({ title: name }), h('p', null, name + ' is here')), null)
}
const First = part('first', 60)
const Second = part('second', 5)

export default function Late() {
  return (
    <main>
      <Suspense fallback={<i>wait</i>}><First /></Suspense>
      <Suspense fallback={<i>wait</i>}><Second /></Suspense>
    </main>
  )
}
`

const config = (root: string, zero: ZeroConfig = {}) => ({
  root,
  configFile: false as const,
  logLevel: 'error' as const,
  plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr', ssr: { mode: 'stream' }, ...zero })],
})

/** Build the app into `dist-one`; the files that each of its bundles came from. */
async function buildBundles(root: string, zero?: ZeroConfig): Promise<Set<string>[]> {
  const bundles: Set<string>[] = []
  const collect: Plugin = {
    name: 'collect-modules',
    generateBundle(_options, bundle) {
      const files = new Set<string>()
      bundles.push(files)
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') for (const file of Object.keys(chunk.modules)) files.add(file)
      }
    },
  }
  const base = config(root, zero)
  await build({ cacheDir: testCacheDir(), ...base, plugins: [...base.plugins, collect], build: { outDir: 'dist-one', emptyOutDir: true } })

  return bundles
}

/** The same, the files of all bundles together. */
async function buildApp(root: string, zero?: ZeroConfig): Promise<Set<string>> {
  return new Set((await buildBundles(root, zero)).flatMap((files) => [...files]))
}

/** The page that the built server answers with, in a process of its own: this one has loaded the packages for the build. */
function ask(server: string, path: string): string {
  // The wrapper of an edge function sets AsyncLocalStorage too.
  const script = `globalThis.AsyncLocalStorage = (await import('node:async_hooks')).AsyncLocalStorage
const { default: handler } = await import(${JSON.stringify(pathToFileURL(server).href)})
const answer = await handler(new Request('https://site.test${path}'))
process.stdout.write(await answer.text(), () => process.exit())`

  return execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf-8' })
}

function makeApp(root: string): void {
  cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), root, { recursive: true })
  writeFileSync(join(root, 'src/routes/late.tsx'), LATE)
}

/** Every package next to zero, and zero, but not the two that only zero lists. */
function installWithoutServer(folder: string): void {
  mkdirSync(folder, { recursive: true })
  const byZero = join(ZERO, 'node_modules/@pyreon')
  for (const name of readdirSync(byZero)) if (!BY_ZERO.includes(name)) symlinkSync(realpathSync(join(byZero, name)), join(folder, name))
  symlinkSync(ZERO, join(folder, 'zero'))
}

/** Where the files of a package are: its folder and `src` or `lib` in it. */
function placeOf(file: string): { name: string; place: string } | undefined {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    if (!existsSync(join(dir, 'package.json'))) continue
    const { name } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as { name?: string }
    const [part, ...inside] = relative(dir, file).split(sep)

    // Not a place: `package.json`, which a package reads for its version, and the
    // entry that zero writes into Vite's cache.
    return name?.startsWith('@pyreon/') && inside.length > 0 && part !== 'node_modules' ? { name, place: join(dir, part!) } : undefined
  }
}

/** Every `@pyreon/*` package in `files`, with the places it comes from. */
function placesIn(files: Iterable<string>): Map<string, Set<string>> {
  const places = new Map<string, Set<string>>()
  for (const file of files) {
    const found = isAbsolute(file) ? placeOf(file) : undefined
    if (found) places.set(found.name, (places.get(found.name) ?? new Set()).add(found.place))
  }

  return places
}

/** The packages that come from more than one place, with the places. */
function twice(files: Iterable<string>): [name: string, places: string[]][] {
  const places = placesIn(files)
  // The two are there at all.
  expect([...places.keys()]).toEqual(expect.arrayContaining(BY_ZERO.map((name) => `@pyreon/${name}`)))

  return [...places].filter(([, found]) => found.size > 1).map(([name, found]) => [name, [...found]])
}

beforeAll(() => {
  makeApp(LISTED)
  makeApp(STRICT)
  makeApp(EDGE)
  for (const name of BY_ZERO) {
    makeApp(own(name))
    for (const part of ['package.json', 'src']) cpSync(join(ZERO, 'node_modules/@pyreon', name, part), join(ownCopy(name), part), { recursive: true, dereference: true })
  }
  writeFileSync(join(EDGE, 'src/routes/edge.tsx'), "export const runtime = 'edge'\nexport default () => <h1>Edge</h1>\n")
  installWithoutServer(join(PROJECT, 'node_modules/@pyreon'))
})

afterAll(() => {
  for (const dir of [LISTED, PROJECT]) rmSync(dir, { recursive: true, force: true })
})

describe.each([
  ['an app that lists the server packages', LISTED],
  ['an app in a subfolder that has them only through zero', STRICT],
])('%s', (_name, root) => {
  describe('built', () => {
    let files: Set<string>
    const server = join(root, 'dist-one/server/entry-server.js')

    beforeAll(async () => {
      files = await buildApp(root)
    }, 180_000)

    it('holds no package twice', () => {
      expect(twice(files)).toEqual([])
    })

    it('streams a page as text', () => {
      const page = ask(server, '/about')
      expect(page.slice(0, 15).toLowerCase()).toBe('<!doctype html>')
      expect(page).toContain('<h1>About</h1>')
    })

    it('a streamed title follows the order of the page, not the order in which its parts are ready', () => {
      const page = ask(server, '/late')
      expect(page.indexOf('second is here')).toBeLessThan(page.indexOf('first is here'))
      expect(page.slice(page.indexOf('second is here'))).not.toMatch(/"first"|>first</)
    })
  })

  describe('in dev', () => {
    let server: ViteDevServer

    beforeAll(async () => {
      server = await createServer({ cacheDir: testCacheDir(), ...config(root), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
    }, 60_000)

    afterAll(() => server.close())

    it('loads no package twice', async () => {
      await server.ssrLoadModule('@pyreon/server')
      await server.ssrLoadModule('@pyreon/runtime-server/internal')
      await server.ssrLoadModule('@pyreon/zero/app')
      expect(twice(server.environments.ssr.moduleGraph.idToModuleMap.keys())).toEqual([])
    }, 60_000)

    it('loads no package twice when `ssr.external` names one', async () => {
      const external = await createServer({
        cacheDir: testCacheDir(),
        ...config(root),
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'custom',
        ssr: { external: BY_ZERO.map((name) => `@pyreon/${name}`) },
      })
      await external.ssrLoadModule('@pyreon/zero/server')
      const files = [...external.environments.ssr.moduleGraph.idToModuleMap.keys()]
      await external.close()
      expect(twice(files)).toEqual([])
      expect(files.filter((file) => !isAbsolute(file) && file.includes('@pyreon/'))).toEqual([])
    }, 60_000)

    it('finds a subpath through the exports of the package, for the browser too', async () => {
      const found = await server.environments.client.pluginContainer.resolveId('@pyreon/server/client')
      expect(found?.id).toMatch(/\/packages\/core\/server\/src\/client\.ts$/)
    })
  })
})

it.each(BY_ZERO)('an app with a copy of its own of %s: the framework uses that one too', async (name) => {
  const files = await buildApp(own(name))
  expect(twice(files)).toEqual([])
  expect([...placesIn(files).get(`@pyreon/${name}`)!]).toEqual([join(ownCopy(name), 'src')])
}, 180_000)

describe('for the edge, where an adapter bundles the server on its own or a second time', () => {
  it.each([
    ['cloudflare', cloudflareAdapter()],
    ['vercel', vercelAdapter()],
    ['netlify', netlifyAdapter({ edge: true })],
    ['deno', denoAdapter()],
  ])('%s', async (_name, adapter) => {
    // Each server by itself: the Node server of Vercel takes `lib`, as in an installed project, the others take `src`.
    const servers = (await buildBundles(EDGE, { adapter })).filter((files) => placesIn(files).has('@pyreon/runtime-server'))
    expect(servers).not.toEqual([])
    expect(servers.flatMap((files) => twice(files))).toEqual([])
    // Cloudflare's one server runs at the edge.
    const second = join(EDGE, 'dist-one', EDGE_SERVER_SUBDIR, 'entry-server.js')
    const page = ask(existsSync(second) ? second : join(EDGE, 'dist-one/server/entry-server.js'), '/edge')
    expect(page.slice(0, 15).toLowerCase()).toBe('<!doctype html>')
    expect(page).toContain('<h1>Edge</h1>')
  }, 180_000)
})
