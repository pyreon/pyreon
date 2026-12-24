// Optional peers of `@pyreon/*` packages in a node SSR build (`../optional-peers`).
//
// Workspace-shaped fixture: a `@pyreon/*` package LINKED into the app, whose
// optional peers resolve only from the package's own `node_modules` (its
// devDependencies there), never from the app root. Vite bundled such a peer's
// whole graph into the server; when the graph named a module nobody installed
// (unzipper 0.12's `require('@aws-sdk/client-s3')` under exceljs, the optional
// peer of `@pyreon/document`) the build failed. Consumer-shaped cases (peer
// installed at the app root, peer absent, peer listed in the app's
// `noExternal`) must keep Vite's own outcome. Built output that must LOAD is
// run in a separate Node process: Node's ESM loader adds no extensions, while
// vitest's and bun's resolvers do and would hide a bad specifier.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import type { Plugin } from 'vite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import pyreon from '../index'
import { bareSpecifierPackage, externalSpecifier, noExternalMatches, pyreonOptionalPeersOf } from '../optional-peers'

function write(path: string, content: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

function cjsPackage(dir: string, name: string, files: Record<string, string>): void {
  write(join(dir, 'package.json'), JSON.stringify({ name, main: 'index.js' }))
  for (const [file, code] of Object.entries(files)) write(join(dir, file), code)
}

const root = mkdtempSync(join(tmpdir(), 'pyreon-optional-peers-'))
const pkg = join(root, 'packages', 'owner')
const app = join(root, 'app')

write(
  join(pkg, 'package.json'),
  JSON.stringify({
    name: '@pyreon/optional-peer-owner',
    type: 'module',
    exports: { '.': './lib/index.js', './plain': './lib/plain.js', './deep': './lib/deep.js', './absent': './lib/absent.js' },
    dependencies: { regulardep: '*' },
    peerDependencies: { fakepeer: '*', plainpeer: '*', deeppeer: '*', absentpeer: '*', '@pyreon/fake-sibling': '*' },
    peerDependenciesMeta: {
      fakepeer: { optional: true },
      plainpeer: { optional: true },
      deeppeer: { optional: true },
      absentpeer: { optional: true },
      '@pyreon/fake-sibling': { optional: true },
    },
  }),
)

write(
  join(pkg, 'lib', 'index.js'),
  "import { tag } from 'regulardep'\n" +
    'export const regular = tag\n' +
    "export async function loadPeer() { const m = await import('fakepeer'); return m.default.hello() }\n",
)

write(
  join(pkg, 'lib', 'plain.js'),
  "export async function loadPlain() { const m = await import('plainpeer'); return m.default.hello() }\n",
)

write(
  join(pkg, 'lib', 'deep.js'),
  "export async function loadDeep() { const m = await import('deeppeer/build/fonts'); return m.default.fonts }\n",
)

write(
  join(pkg, 'lib', 'absent.js'),
  "export async function loadAbsent() { const m = await import('absentpeer'); return m.default }\n",
)

// The peer's graph names a module that is installed nowhere.
cjsPackage(join(pkg, 'node_modules', 'fakepeer'), 'fakepeer', {
  'index.js':
    "exports.hello = () => 'PEER_SOURCE'\n" +
    "exports.s3 = function () { return require('@aws-sdk/client-s3-not-installed') }\n",
})

cjsPackage(join(pkg, 'node_modules', 'plainpeer'), 'plainpeer', {
  'index.js': "exports.hello = () => 'PLAIN_PEER_SOURCE'\n",
})

// No `exports` map: a deep import names a file without its extension.
const deeppeerFiles = { 'index.js': '', 'build/fonts.js': "exports.fonts = 'DEEP_FONTS'\n" }
cjsPackage(join(pkg, 'node_modules', 'deeppeer'), 'deeppeer', deeppeerFiles)

write(
  join(pkg, 'node_modules', 'regulardep', 'package.json'),
  JSON.stringify({ name: 'regulardep', type: 'module', exports: { '.': './index.js' } }),
)

write(join(pkg, 'node_modules', 'regulardep', 'index.js'), "export const tag = 'REGULAR_SOURCE'\n")

write(join(app, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }))
mkdirSync(join(app, 'node_modules', '@pyreon'), { recursive: true })
symlinkSync(pkg, join(app, 'node_modules', '@pyreon', 'optional-peer-owner'), 'dir')

// Consumer-shaped: a published `@pyreon/*` package INSIDE the app's
// node_modules, its optional peer installed by the app (no `exports` map).
const consumerOwner = join(app, 'node_modules', '@pyreon', 'consumer-owner')

write(
  join(consumerOwner, 'package.json'),
  JSON.stringify({
    name: '@pyreon/consumer-owner',
    type: 'module',
    exports: { '.': './index.js' },
    peerDependencies: { rootdeep: '*' },
    peerDependenciesMeta: { rootdeep: { optional: true } },
  }),
)

write(
  join(consumerOwner, 'index.js'),
  "export async function loadRootDeep() { const m = await import('rootdeep/build/fonts'); return m.default.fonts }\n",
)

cjsPackage(join(app, 'node_modules', 'rootdeep'), 'rootdeep', {
  'index.js': '',
  'build/fonts.js': "exports.fonts = 'ROOT_DEEP_FONTS'\n",
})

const entries: Record<string, string> = {
  'entry.js': "export { regular, loadPeer } from '@pyreon/optional-peer-owner'\n",
  'entry-plain.js': "export { loadPlain } from '@pyreon/optional-peer-owner/plain'\n",
  'entry-deep.js': "export { loadDeep } from '@pyreon/optional-peer-owner/deep'\n",
  'entry-absent.js': "export { loadAbsent } from '@pyreon/optional-peer-owner/absent'\n",
  'entry-consumer.js': "export { loadRootDeep } from '@pyreon/consumer-owner'\n",
}

for (const [file, code] of Object.entries(entries)) write(join(app, file), code)

afterAll(() => rmSync(root, { recursive: true, force: true }))

let outCount = 0

/** A real Vite SSR build; returns the output directory and all emitted JS. */
async function ssrBuild(
  entry: string,
  ssr: { noExternal?: true | (string | RegExp)[]; target?: 'webworker' } = {},
): Promise<{ outDir: string; code: string }> {
  const outDir = join(app, `dist-${++outCount}`)
  await build({
    root: app,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    cacheDir: join(app, '.vite'),
    plugins: [pyreon()],
    ...(Object.keys(ssr).length > 0 ? { ssr } : {}),
    build: {
      outDir,
      minify: false,
      ssr: join(app, entry),
      rollupOptions: { output: { entryFileNames: 'entry.mjs' } },
    },
  })
  const code = listJs(outDir)
    .map((f) => readFileSync(f, 'utf-8'))
    .join('\n')

  return { outDir, code }
}

function listJs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listJs(join(dir, d.name)) : /\.m?js$/.test(d.name) ? [join(dir, d.name)] : [],
  )
}

/** Import the built entry in a fresh NODE process and print `await mod[fn]()`. */
function runUnderNode(entryFile: string, fn: string): { status: number | null; out: string } {
  const r = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const m = await import(${JSON.stringify(entryFile)}); console.log(await m[${JSON.stringify(fn)}]())`,
    ],
    { encoding: 'utf-8' },
  )

  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('optional peers of @pyreon/* packages in a node SSR build', () => {
  it('a peer that resolves only inside the linked package stays a runtime import', async () => {
    const { code } = await ssrBuild('entry.js')
    expect(code).not.toContain('PEER_SOURCE')
    expect(code).toMatch(/import\(\s*["']fakepeer["']\s*\)/)
    // A regular dependency of the same package is still bundled by Vite's rules.
    expect(code).toContain('REGULAR_SOURCE')
  }, 60_000)

  it('a deep import into a peer without `exports` gets the specifier Node can load', async () => {
    const { outDir, code } = await ssrBuild('entry-deep.js')
    expect(code).toMatch(/import\(\s*["']deeppeer\/build\/fonts\.js["']\s*\)/)
    // Deployed with the peer installed next to the server: Node must load it.
    const deploy = join(root, 'deploy')
    cpSync(outDir, join(deploy, 'dist'), { recursive: true })
    cjsPackage(join(deploy, 'node_modules', 'deeppeer'), 'deeppeer', deeppeerFiles)
    const r = runUnderNode(join(deploy, 'dist', 'entry.mjs'), 'loadDeep')
    expect(r.out).toContain('DEEP_FONTS')
    expect(r.status).toBe(0)
  }, 60_000)

  it('a peer the consumer installed keeps Vite’s external specifier and loads under Node', async () => {
    const { outDir, code } = await ssrBuild('entry-consumer.js')
    expect(code).toMatch(/import\(\s*["']rootdeep\/build\/fonts\.js["']\s*\)/)
    const r = runUnderNode(join(outDir, 'entry.mjs'), 'loadRootDeep')
    expect(r.out).toContain('ROOT_DEEP_FONTS')
    expect(r.status).toBe(0)
  }, 60_000)

  it('a peer that is not installed keeps Vite’s throwing stub (no bare import left behind)', async () => {
    const { code } = await ssrBuild('entry-absent.js')
    expect(code).not.toMatch(/import\(\s*["']absentpeer["']\s*\)/)
    expect(code).toContain('Could not resolve "absentpeer"')
  }, 60_000)

  it('the app’s own `noExternal` naming the peer bundles it', async () => {
    const { code } = await ssrBuild('entry-plain.js', { noExternal: [/@pyreon\//, 'plainpeer'] })
    expect(code).toContain('PLAIN_PEER_SOURCE')
    const all = await ssrBuild('entry-plain.js', { noExternal: [/./] })
    expect(all.code).toContain('PLAIN_PEER_SOURCE')
  }, 60_000)

  it('an edge build (noExternal: true, webworker) still bundles it', async () => {
    const { code } = await ssrBuild('entry-plain.js', { noExternal: true, target: 'webworker' })
    expect(code).toContain('PLAIN_PEER_SOURCE')
  }, 60_000)

  it('dev (vite serve) is unchanged: the rule never runs', async () => {
    const plugin = pyreon() as Plugin & {
      config: (u: unknown, e: unknown) => unknown
      resolveId: (this: unknown, id: string, importer?: string) => Promise<unknown>
    }
    plugin.config({ root: app }, { command: 'serve', mode: 'development', isPreview: false, isSsrBuild: false })
    const resolve = vi.fn(async () => ({ id: join(pkg, 'node_modules', 'plainpeer', 'index.js') }))
    const ctx = {
      environment: { config: { consumer: 'server', ssr: {}, resolve: { conditions: [], noExternal: [/@pyreon\//] } } },
      resolve,
      warn: () => {},
    }
    const result = await plugin.resolveId.call(ctx, 'plainpeer', join(pkg, 'lib', 'plain.js'))
    expect(result).toBeUndefined()
    expect(resolve).not.toHaveBeenCalled()
  })
})

describe('bareSpecifierPackage', () => {
  it('names the package of a bare specifier', () => {
    expect(bareSpecifierPackage('exceljs')).toBe('exceljs')
    expect(bareSpecifierPackage('exceljs/dist/es5')).toBe('exceljs')
    expect(bareSpecifierPackage('@scope/pkg/sub/path')).toBe('@scope/pkg')
  })

  it('is undefined for relative, absolute, protocol, virtual and subpath-import ids', () => {
    for (const id of ['./x', '../x', '/abs/x', 'node:fs', 'virtual:zero/routes', '\0id', '#internal', '@scope', '']) {
      expect(bareSpecifierPackage(id)).toBeUndefined()
    }
  })
})

describe('pyreonOptionalPeersOf', () => {
  it('lists the owner package optional peers, never @pyreon/* ones', () => {
    const cache = new Map<string, ReadonlySet<string>>()
    const peers = pyreonOptionalPeersOf(join(pkg, 'lib', 'index.js?v=1'), cache)
    expect([...peers].sort()).toEqual(['absentpeer', 'deeppeer', 'fakepeer', 'plainpeer'])
    expect(cache.get(join(pkg, 'lib'))).toBe(peers)
    expect(cache.get(pkg)).toBe(peers)
  })

  it('is empty for a module outside any @pyreon/* package', () => {
    const cache = new Map<string, ReadonlySet<string>>()
    expect(pyreonOptionalPeersOf(join(pkg, 'node_modules', 'fakepeer', 'index.js'), cache).size).toBe(0)
    expect(pyreonOptionalPeersOf(join(app, 'entry.js'), cache).size).toBe(0)
    expect(pyreonOptionalPeersOf('virtual:zero/routes', cache).size).toBe(0)
  })
})

describe('noExternalMatches', () => {
  it('true, strings and regexes, alone or in a list', () => {
    expect(noExternalMatches(true, 'pdfmake')).toBe(true)
    expect(noExternalMatches('pdfmake', 'pdfmake')).toBe(true)
    expect(noExternalMatches([/@pyreon\//, 'pdfmake'], 'pdfmake')).toBe(true)
    expect(noExternalMatches([/./], 'pdfmake')).toBe(true)
    expect(noExternalMatches([/@pyreon\//], 'pdfmake')).toBe(false)
    expect(noExternalMatches(undefined, 'pdfmake')).toBe(false)
  })
})

describe('externalSpecifier', () => {
  it('adds the resolved extension only for a deep import into a package without exports', () => {
    const file = join(pkg, 'node_modules', 'deeppeer', 'build', 'fonts.js')
    expect(externalSpecifier('deeppeer/build/fonts', 'deeppeer', file)).toBe('deeppeer/build/fonts.js')
    expect(externalSpecifier('deeppeer/build/fonts.js', 'deeppeer', file)).toBe('deeppeer/build/fonts.js')
    expect(externalSpecifier('deeppeer', 'deeppeer', join(pkg, 'node_modules', 'deeppeer', 'index.js'))).toBe(
      'deeppeer',
    )
    // A package with an `exports` map: the specifier is an exports key, never a file path.
    expect(
      externalSpecifier('regulardep/x', 'regulardep', join(pkg, 'node_modules', 'regulardep', 'x.js')),
    ).toBe('regulardep/x')
  })
})
