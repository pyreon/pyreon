/**
 * Vercel uploads the function folder and no `node_modules`, so the server in it
 * holds its npm packages. Real builds of one small app: the function is copied
 * to a folder that has no `node_modules` above it and answers from there over
 * http, called by the rule of Vercel's launcher, in a process of its own.
 */
import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { nodeAdapter, vercelAdapter } from '../../adapters'
import type { Adapter, ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const WORK = resolve(import.meta.dirname, '.tmp-fixture-self-contained')
const LAUNCHER = resolve(import.meta.dirname, '../../../../../../scripts/_vercel-launcher.mjs')
const OUTSIDE = mkdtempSync(join(tmpdir(), 'zero-self-contained-'))

/** What a package tries and can do without: it goes on with the error of the runtime. */
const TRIED = ['not-installed', './addon.node', 'addon-lib', './no-file', 'esm-lib/not-exported']

const PACKAGES: Record<string, string> = {
  'esm-lib/package.json': '{ "name": "esm-lib", "version": "1.0.0", "type": "module", "exports": "./index.js" }',
  'esm-lib/index.js': `export { nested as name } from 'nested-lib'`,
  'esm-lib/node_modules/nested-lib/package.json': '{ "name": "nested-lib", "version": "1.0.0", "type": "module", "exports": { "bun": "./other.js", "browser": "./other.js", "node": "./node.js" } }',
  'esm-lib/node_modules/nested-lib/other.js': `export const nested = 'the wrong build'`,
  'esm-lib/node_modules/nested-lib/node.js': `export const nested = 'a package'`,
  'cjs-lib/package.json': '{ "name": "cjs-lib", "version": "1.0.0", "main": "index.js" }',
  'cjs-lib/index.js': `const { basename } = require('path')
const tried = []
${TRIED.map((id) => `try { require('${id}'); tried.push('loaded') } catch (err) { tried.push(err.code) }`).join('\n')}
module.exports = (path) => [basename(path), ...tried].join(' ')`,
  'cjs-lib/addon.node': '\0 no JavaScript',
  'addon-lib/package.json': '{ "name": "addon-lib", "version": "1.0.0", "main": "addon.node" }',
  'addon-lib/addon.node': '\0 no JavaScript',
  'lazy-lib/package.json':
    '{ "name": "lazy-lib", "version": "1.0.0", "type": "module", "exports": "./index.js", "peerDependencies": { "optional-peer": "1" }, "peerDependenciesMeta": { "optional-peer": { "optional": true } } }',
  'lazy-lib/index.js': `const code = (load) => load().catch((err) => err.code)
export const missing = () => Promise.all([code(() => import('optional-peer')), code(() => import('not-installed'))])`,
}

const page = (body: string, head = '') => `import { useLoaderData } from '@pyreon/router'
${head}
export default function Page() {
  const data = useLoaderData<{ text: string }>()
  return <h1>{data().text}</h1>
}
export async function loader() {
  ${body}
}
`

const HOME = page(`return { text: 'Hello from ' + name }`, `import { name } from 'esm-lib'`)

const ROUTES = {
  'index.tsx': HOME,
  'commonjs.tsx': page(`return { text: read('/a/file.txt') }`, `import read from 'cjs-lib'`),
  'lazy.tsx': page(`return { text: (await (await import('lazy-lib')).missing()).join(' ') }`),
  'native.tsx': page(`return { text: String(await import('sharp').then(() => 'sharp', () => 'no sharp')) }`),
  'file.tsx': `import { name } from 'esm-lib'\nexport const renderMode = 'ssg'\nexport default () => <h1>{'A file from ' + name}</h1>\n`,
}

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}

async function buildApp(name: string, adapter: Adapter, mode: ZeroConfig['mode'], routes: Record<string, string>): Promise<string> {
  const root = join(WORK, name)
  cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), root, { recursive: true })
  rmSync(join(root, 'src/routes'), { recursive: true })
  write(join(root, 'src/routes'), routes)
  write(join(root, 'node_modules'), PACKAGES)
  // Mode 'auto' reads the routes of the working directory when the plugin is made.
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root)
  const zero = zeroPlugin({ mode, adapter })
  cwd.mockRestore()
  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zero],
    build: { outDir: 'dist', emptyOutDir: true },
  })

  return root
}

/** Copies the function out of the repo, starts it in a new process and gives status and heading of each path. */
async function ask(root: string, func: string, paths: string[]): Promise<unknown> {
  const dir = mkdtempSync(join(OUTSIDE, 'func-'))
  cpSync(join(root, '.vercel/output/functions', func), dir, { recursive: true })
  const source = `const { serveVercelFunction } = await import(${JSON.stringify(LAUNCHER)})
const origin = await serveVercelFunction(${JSON.stringify(join(dir, 'index.js'))})
const answers = []
for (const path of ${JSON.stringify(paths)}) {
  const res = await fetch(origin + path)
  answers.push([res.status, /<h1[^>]*>(.*?)<\\/h1>/.exec(await res.text())?.[1]])
}
console.log('RESULT' + JSON.stringify(answers))
process.exit(0)`
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', source], {
    cwd: dir,
    env: { ...process.env, NODE_ENV: 'production' },
  })

  return JSON.parse(stdout.slice(stdout.lastIndexOf('RESULT') + 6))
}

afterAll(() => {
  rmSync(WORK, { recursive: true, force: true })
  rmSync(OUTSIDE, { recursive: true, force: true })
})

describe.each(['ssr', 'isr', 'auto'] as const)("the Vercel function of mode '%s'", (mode) => {
  let root: string
  beforeAll(async () => {
    root = await buildApp(mode, vercelAdapter(), mode, ROUTES)
  }, 120_000)

  it('answers without node_modules', async () => {
    expect(await ask(root, 'ssr.func', ['/', '/commonjs', '/lazy', '/native'])).toEqual([
      [200, 'Hello from a package'],
      [200, ['file.txt', ...TRIED.map(() => 'MODULE_NOT_FOUND')].join(' ')],
      [200, 'ERR_MODULE_NOT_FOUND ERR_MODULE_NOT_FOUND'],
      [200, 'no sharp'],
    ])
  })

  it('has no build tool in it', () => {
    expect(readdirSync(join(root, '.vercel/output/functions/ssr.func/assets')).filter((file) => /postcss|jiti/.test(file))).toEqual([])
  })

  it('leaves the prerendered page as it was', () => {
    expect(readFileSync(join(root, '.vercel/output/static/file/index.html'), 'utf8')).toContain('A file from a package')
  })
})

it('the Node function beside an edge function answers without node_modules', async () => {
  const root = await buildApp('split', vercelAdapter({ runtime: 'edge' }), 'ssr', {
    'index.tsx': HOME,
    'node.tsx': `export const runtime = 'nodejs'\n${HOME}`,
  })
  expect(await ask(root, 'ssr-node.func', ['/node'])).toEqual([[200, 'Hello from a package']])
}, 120_000)

it('a server that runs beside its node_modules imports the packages from there', async () => {
  const root = await buildApp('node', nodeAdapter(), 'ssr', { 'index.tsx': HOME })
  const files = readdirSync(join(root, 'dist/server'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.js'))
  const code = files.map((file) => readFileSync(join(root, 'dist/server', file), 'utf8')).join('\n')
  expect(code).toMatch(/from\s*["']esm-lib["']/)
}, 120_000)

it('an import of the app that does not resolve stops the build', async () => {
  await expect(buildApp('typo', vercelAdapter(), 'ssr', { 'index.tsx': `import 'not-installed'\n${HOME}` })).rejects.toThrow(/not-installed/)
}, 120_000)
