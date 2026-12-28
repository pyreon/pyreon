import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { invalidateRouteScanCache } from '../fs-router'
import type { ZeroUserConfig } from '../types'
import { zeroPlugin } from '../vite-plugin'

const PAGE = 'export default () => null\n'
const GUARD = 'export const guard = () => true\n'
const dirs: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  invalidateRouteScanCache()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** What the plugin warns about guards while it serves the routes module of a project with `files`. */
async function guardWarnings(files: Record<string, string>, config: ZeroUserConfig): Promise<string[]> {
  const root = mkdtempSync(join(tmpdir(), 'zero-guarded-isr-'))
  dirs.push(root)
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, 'src/routes', file)), { recursive: true })
    writeFileSync(join(root, 'src/routes', file), source)
  }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const main = zeroPlugin(config).find((p) => p.name === 'pyreon-zero')!
  const hook = <T>(h: unknown) => (typeof h === 'function' ? h : (h as { handler: T }).handler) as T
  hook<(c: unknown) => void>(main.configResolved).call(main, { root, plugins: [{ name: 'pyreon' }], server: {}, define: {}, base: '/', build: {} })
  const id = hook<(id: string) => string>(main.resolveId).call(main, 'virtual:zero/routes')
  await hook<(id: string, o?: unknown) => Promise<unknown>>(main.load).call(main, id, {})

  return warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('have a guard'))
}

it.each<[string, ZeroUserConfig]>([
  ['the default cache key', { mode: 'isr', isr: { revalidate: 60 } }],
  ['a cacheKey function', { mode: 'isr', isr: { revalidate: 60, cacheKey: (req) => new URL(req.url).pathname } }],
])('the routes module names the guarded isr pages once, under %s', async (name, config) => {
  const at = name.replaceAll(' ', '-')
  const files = {
    [`${at}/team.ts`]: PAGE + GUARD,
    [`${at}/admin/_layout.ts`]: `export const layout = () => null\n${GUARD}`,
    [`${at}/admin/users/[id].ts`]: PAGE,
    [`${at}/blog.ts`]: PAGE,
    [`${at}/live.ts`]: `${PAGE}${GUARD}export const revalidate = 0\n`,
  }
  const [line, ...more] = await guardWarnings(files, config)
  expect(more).toEqual([])
  expect(line).toMatch(/^\[Pyreon\] These "isr" routes have a guard and are rendered for every request: /)
  const names = line!.slice(line!.indexOf('request: ') + 9, line!.indexOf('. To keep')).split(', ')
  expect(names.toSorted()).toEqual([`/${at}/admin/users/:id`, `/${at}/team`])
})

it.each<[string, 'prefix-except-default' | 'prefix', string]>([
  ['the unprefixed pattern', 'prefix-except-default', '/i18n-default/team'],
  ['the first locale when every pattern has one', 'prefix', '/de/i18n-prefix/team'],
])('names a page once for all its locales: %s', async (_name, strategy, named) => {
  const file = `${named.split('/').at(-2)}/team.ts`
  const lines = await guardWarnings(
    { [file]: PAGE + GUARD },
    { mode: 'isr', isr: { revalidate: 60 }, i18n: { locales: ['de', 'en', 'cs'], defaultLocale: 'en', strategy } },
  )
  expect(lines).toEqual([expect.stringContaining(`for every request: ${named}. To keep`)])
})

it('says nothing when the app renders every page for every request', async () => {
  expect(await guardWarnings({ 'app-zero.ts': PAGE + GUARD }, { mode: 'isr', isr: { revalidate: 0 } })).toEqual([])
})

it('says nothing in an ssr app', async () => {
  expect(await guardWarnings({ 'team.ts': PAGE + GUARD }, { mode: 'ssr' })).toEqual([])
})
