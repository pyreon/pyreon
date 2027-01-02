/**
 * zero's half of `globalThis.__PYREON_ROUTER_TITLES__`, which leaves out what
 * hands the title of a route to the head. As for the loaders
 * (`router-loaders-flag.test.ts`): the scan answers `true` for every doubt, the
 * plugin defines it for `vite build` only and never over a value of the user,
 * and a server whose routes have a title that the scan did not see says so.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { routesDeclareTitlesSync } from '../fs-router'

const FLAG = 'globalThis.__PYREON_ROUTER_TITLES__'
const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const fs = { existsSync, readdirSync, readFileSync, statSync }
const vitePluginModulePromise = import('../vite-plugin')
const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A project whose src/routes holds `files` (path → source). */
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'zero-titles-flag-'))
  folders.push(root)
  for (const [path, source] of Object.entries(files)) {
    const file = join(root, 'src/routes', path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }

  return root
}

const PAGE = 'export default function P() { return null }\n'
const withMeta = (code: string): string => `${code}\n${PAGE}`

describe('routesDeclareTitlesSync', () => {
  const scan = (files: Record<string, string>): boolean => routesDeclareTitlesSync(join(project(files), 'src/routes'), fs)

  it.each([
    ['no meta', PAGE],
    ['a meta without a title', withMeta(`export const meta = { description: 'Prices', nav: { order: 2 } }`)],
    ['a meta that is only a type', withMeta(`export type meta = { title: string }`)],
    ['a title that belongs to something else', withMeta(`export const card = { title: 'A' }\nexport const meta = { description: 'b' }`)],
  ])('is false with %s', (_, source) => {
    expect(scan({ 'index.tsx': source, 'index.server.ts': `export const loader = () => ({ title: 'A' })` })).toBe(false)
  })

  it.each([
    ['a title', `export const meta = { title: 'Prices' }`],
    ['a quoted title', `export const meta = { 'title': 'Prices' }`],
    ['an escape', `export const meta = { 'titl\\u0065': 'Prices' }`],
    ['a typed one', `export const meta = { title: 'Prices' } satisfies { title: string }`],
    ['a meta that is made', `const site = { title: 'Site' }\nexport const meta = { ...site }`],
    ['a meta that comes from another file', `export { meta } from '../meta'`],
    ['a meta in an export list', `const meta = { title: 'Prices' }\nexport { meta }`],
  ])('is true with %s, in a page and in a layout', (_, code) => {
    expect(scan({ 'index.tsx': PAGE, 'shop/[id].tsx': withMeta(code) })).toBe(true)
    expect(scan({ 'index.tsx': PAGE, 'shop/_layout.tsx': withMeta(code) })).toBe(true)
  })

  it('is true when there is no folder of routes, and when a file cannot be read', () => {
    const folder = join(project({ 'index.tsx': PAGE }), 'src/routes')
    expect(routesDeclareTitlesSync(join(folder, 'none'), fs)).toBe(true)
    const readFileSync = (() => {
      throw new Error('EACCES')
    }) as never
    expect(routesDeclareTitlesSync(folder, { ...fs, readFileSync })).toBe(true)
  })
})

describe('the define of the plugin', () => {
  async function defineOf(files: Record<string, string>, command: 'build' | 'serve', define?: object): Promise<Record<string, string>> {
    const { zeroPlugin } = await vitePluginModulePromise
    const plugins = zeroPlugin({})
    const plugin = (Array.isArray(plugins) ? plugins[0] : plugins) as {
      config: (config: object, env: object) => Promise<{ define: Record<string, string> }>
    }

    return (await plugin.config({ root: project(files), ...(define && { define }) }, { command, mode: 'production' })).define
  }

  it('says what the scan found, in a build', async () => {
    expect((await defineOf({ 'index.tsx': PAGE }, 'build'))[FLAG]).toBe('false')
    expect((await defineOf({ 'index.tsx': withMeta(`export const meta = { title: 'A' }`) }, 'build'))[FLAG]).toBe('true')
  })

  it('is not there in dev, nor over a value of the user', async () => {
    expect(await defineOf({ 'index.tsx': PAGE }, 'serve')).not.toHaveProperty([FLAG])
    expect(await defineOf({ 'index.tsx': PAGE }, 'build', { [FLAG]: 'true' })).not.toHaveProperty([FLAG])
  })
})

describe('createServer', () => {
  const page = { path: '/', component: () => null }
  const titled = { path: '/a', component: () => null, meta: { title: 'A' } }

  it.each([
    ['a title that the build left out', false, [page, { ...page, path: '/in', children: [titled] }], 1],
    ['the title of a not-found page that the build left out', false, [{ ...page, notFoundMeta: { title: 'Nothing here' } }], 1],
    ['no title', false, [page], 0],
    ['titles in the build', true, [titled], 0],
    ['no define', undefined, [titled], 0],
  ])('%s', (_, flag, routes, times) => {
    if (flag !== undefined) vi.stubGlobal('__PYREON_ROUTER_TITLES__', flag)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    createServer({ routes })
    expect(warn.mock.calls.filter(([text]) => String(text).includes(`define: { '${FLAG}': 'true' }`))).toHaveLength(times)
  })
})

// `isOut` is a name that only this part of the router has, and one that a minifier keeps.
it.each([
  [undefined, true],
  ['true', true],
  ['false', false],
])('a build with the define %s has it: %s', async (value, isThere) => {
  const { build } = await import('vite')
  const folder = mkdtempSync(join(PKG, '.titles-flag-'))
  folders.push(folder)
  const entry = join(folder, 'entry.ts')
  writeFileSync(entry, `import { createRouter, Link, RouterView } from '@pyreon/router'\nexport const r = [createRouter, Link, RouterView]\n`)
  const out = (await build({
    configFile: false,
    root: folder,
    logLevel: 'silent',
    resolve: { conditions: ['bun', 'import', 'module', 'browser', 'default'] },
    define: { 'process.env.NODE_ENV': '"production"', ...(value && { [FLAG]: value }) },
    build: {
      write: false,
      minify: true,
      lib: { entry, formats: ['es'], fileName: 'out' },
      rollupOptions: { external: [/^@pyreon\/(?!router)/, /^@pyreon\/router\/.+/] },
    },
  })) as { output: { code?: string }[] }[]
  const code = out.flatMap(({ output }) => output).map((chunk) => chunk.code ?? '').join('\n')
  expect(code).toContain('strip')
  expect(code.includes('isOut')).toBe(isThere)
}, 60_000)
