// Optional peers of `@pyreon/*` packages stay external in a node SSR build
// (`../optional-peers`). Workspace-shaped fixture: the `@pyreon/*` package is
// LINKED into the app, and its optional peer resolves only from the package's
// own `node_modules` (a devDependency there), never from the app root. Vite
// then bundled the peer's whole graph into the server; when that graph names a
// module nobody installed (unzipper 0.12's `require('@aws-sdk/client-s3')`
// under exceljs, the optional peer of `@pyreon/document`) the build failed.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import type { Rollup } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import pyreon from '../index'
import { bareSpecifierPackage, pyreonOptionalPeersOf } from '../optional-peers'

function write(path: string, content: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

const root = mkdtempSync(join(tmpdir(), 'pyreon-optional-peers-'))
const pkg = join(root, 'packages', 'owner')
const app = join(root, 'app')

write(
  join(pkg, 'package.json'),
  JSON.stringify({
    name: '@pyreon/optional-peer-owner',
    type: 'module',
    exports: { '.': './lib/index.js', './plain': './lib/plain.js' },
    dependencies: { regulardep: '*' },
    peerDependencies: { fakepeer: '*', plainpeer: '*', '@pyreon/fake-sibling': '*' },
    peerDependenciesMeta: {
      fakepeer: { optional: true },
      plainpeer: { optional: true },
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

// The peer's graph names a module that is installed nowhere.
write(join(pkg, 'node_modules', 'fakepeer', 'package.json'), JSON.stringify({ name: 'fakepeer', main: 'index.js' }))

write(
  join(pkg, 'node_modules', 'fakepeer', 'index.js'),
  "exports.hello = () => 'PEER_SOURCE'\n" +
    "exports.s3 = function () { return require('@aws-sdk/client-s3-not-installed') }\n",
)

write(join(pkg, 'node_modules', 'plainpeer', 'package.json'), JSON.stringify({ name: 'plainpeer', main: 'index.js' }))
write(join(pkg, 'node_modules', 'plainpeer', 'index.js'), "exports.hello = () => 'PLAIN_PEER_SOURCE'\n")

write(
  join(pkg, 'node_modules', 'regulardep', 'package.json'),
  JSON.stringify({ name: 'regulardep', type: 'module', main: 'index.js' }),
)

write(join(pkg, 'node_modules', 'regulardep', 'index.js'), "export const tag = 'REGULAR_SOURCE'\n")

write(join(app, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }))
mkdirSync(join(app, 'node_modules', '@pyreon'), { recursive: true })
symlinkSync(pkg, join(app, 'node_modules', '@pyreon', 'optional-peer-owner'), 'dir')
write(join(app, 'entry.js'), "export { regular, loadPeer } from '@pyreon/optional-peer-owner'\n")
write(join(app, 'entry-plain.js'), "export { loadPlain } from '@pyreon/optional-peer-owner/plain'\n")

afterAll(() => rmSync(root, { recursive: true, force: true }))

async function ssrBuild(entry: string, edge = false): Promise<string> {
  const out = await build({
    root: app,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    cacheDir: join(app, '.vite'),
    plugins: [pyreon()],
    ...(edge ? { ssr: { noExternal: true, target: 'webworker' as const } } : {}),
    build: { write: false, minify: false, ssr: join(app, entry) },
  })

  return ((Array.isArray(out) ? out[0] : out) as Rollup.RollupOutput).output
    .map((c) => ('code' in c ? c.code : ''))
    .join('\n')
}

describe('optional peers of @pyreon/* packages in a node SSR build', () => {
  it('stay a runtime import instead of bundling the peer graph', async () => {
    const code = await ssrBuild('entry.js')
    expect(code).not.toContain('PEER_SOURCE')
    expect(code).toMatch(/import\(\s*["']fakepeer["']\s*\)/)
    // A regular dependency of the same package is still bundled by Vite's rules.
    expect(code).toContain('REGULAR_SOURCE')
  }, 60_000)

  it('an edge build (noExternal: true, webworker) still bundles them', async () => {
    const code = await ssrBuild('entry-plain.js', true)
    expect(code).toContain('PLAIN_PEER_SOURCE')
  }, 60_000)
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
    expect([...peers].sort()).toEqual(['fakepeer', 'plainpeer'])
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
