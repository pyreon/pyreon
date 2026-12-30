// @vitest-environment node
/** `routes/(admin)/users.tsx` is the page `/users`, and so is its key in `routeRules`. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createLogger, resolveConfig } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import type { RouteRule, RouteRules } from '../route-modes'
import { keysWithFolders } from '../rule-folders'
import { zeroPlugin } from '../vite-plugin'

const FILES = [
  'index.tsx', 'about.tsx', '_layout.tsx',
  '(admin)/_layout.tsx', '(admin)/users/index.tsx', '(admin)/users/[id].tsx', '(admin)/roles.tsx', '(admin)/logs/[...path].tsx',
  'shop/(cart)/cart.tsx', 'shop/(cart)/pay/[step].tsx', 'shop/index.tsx', 'shop/sale.tsx',
]

const problem = (key: string, folder: string, keys = ''): string => `\`routeRules["${key}"]\` has the name of the folder \`${folder}\`, which is no part of an address.${keys && ` Write ${keys}.`}`

describe('a key with the name of a folder in parentheses', () => {
  it.each([
    ['/(admin)/users', '(admin)', '"/users"'],
    ['/(admin)/users/**', '(admin)', '"/users/**"'],
    ['/(admin)/users/7', '(admin)', '"/users/7"'],
    // Without the folder it is for the other pages too, so each page has a key.
    ['/(admin)/**', '(admin)', '"/logs/**", "/roles", "/users", "/users/*"'],
    ['/(admin)/*', '(admin)', '"/roles", "/users"'],
    ['/shop/(cart)/**', '(cart)', '"/shop/cart", "/shop/pay/*"'],
    ['/**/(cart)/cart', '(cart)', '"/**/cart"'],
    ['/%28admin%29/roles', '(admin)', '"/roles"'],
  ])('%s: the message has the keys to write', (key, folder, keys) => {
    const found = (rule: RouteRule): object => keysWithFolders({ [key]: rule }, FILES)
    expect(found({ frame: 'deny' })).toEqual({ problems: [problem(key, folder, keys)], warnings: [] })
    expect(found({ renderMode: 'ssr', frame: false })).toEqual({ problems: [problem(key, folder, keys)], warnings: [] })
    expect(found({ renderMode: 'ssr' })).toEqual({ problems: [], warnings: [problem(key, folder, keys)] })
  })

  it('the folder alone has no address: the message has the keys of its pages', () => {
    const said = (key: string, files = FILES): string[] => keysWithFolders({ [key]: { frame: 'deny' } }, files).problems
    const folder = (key: string, rest: string): string => `\`routeRules["${key}"]\` is a folder without an address, not a page. ${rest}`
    expect(said('/(admin)')).toEqual([folder('/(admin)', 'Write "/logs/**", "/roles", "/users", "/users/*".')])
    expect(said('/(admin)', FILES.slice(1))).toEqual(said('/(admin)'))
    expect(said('/shop/(cart)')).toEqual([folder('/shop/(cart)', 'Write "/shop/cart", "/shop/pay/*".')])
    expect(said('/(empty)', ['index.tsx', '(empty)/_layout.tsx'])).toEqual([folder('/(empty)', 'It is for no page: remove the key.')])
    // With a page in the folder itself it is the key for that page.
    expect(said('/(home)', ['(home)/index.tsx', 'about.tsx'])).toEqual([problem('/(home)', '(home)', '"/"')])
    expect(said('/shop/(cart)', ['shop/(cart)/index.tsx', 'shop/sale.tsx'])).toEqual([problem('/shop/(cart)', '(cart)', '"/shop"')])
  })

  it('a key for no page is to be removed, and of many keys the first ten are there', () => {
    expect(keysWithFolders({ '/(empty)/**': { frame: 'deny' } }, ['index.tsx', '(empty)/_layout.tsx']).problems).toEqual([`${problem('/(empty)/**', '(empty)')} It is for no page: remove the key.`])
    const many = Array.from({ length: 12 }, (_, i) => `(admin)/page-${String(i).padStart(2, '0')}.tsx`)
    expect(keysWithFolders({ '/(admin)/**': { frame: 'deny' } }, ['index.tsx', ...many]).problems[0]).toMatch(/ Write "\/page-00", .*"\/page-09" and 2 more\.$/)
  })

  it('without such a folder, or with a page that has the name in its address, it is a name', () => {
    const rules: RouteRules = { '/(old)/**': { frame: 'deny' }, '/docs/(admin': { frame: 'deny' }, '/users': { frame: 'deny' } }
    expect(keysWithFolders(rules, FILES)).toEqual({ problems: [], warnings: [] })
    expect(keysWithFolders({ '/(admin)/**': { frame: 'deny' } }, [...FILES, '%28admin%29/a.tsx'])).toEqual({ problems: [], warnings: [] })
    expect(keysWithFolders(undefined, FILES)).toEqual({ problems: [], warnings: [] })
  })
})

describe('a build and `zero dev`', () => {
  let root = ''
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  /** What the start of the plugin says, for an app with {@link FILES}. */
  async function start(command: 'serve' | 'build', routeRules: RouteRules, files = FILES): Promise<string[]> {
    root = mkdtempSync(join(tmpdir(), 'zero-rule-folders-'))
    for (const file of files) {
      mkdirSync(dirname(join(root, 'src/routes', file)), { recursive: true })
      writeFileSync(join(root, 'src/routes', file), 'export default () => null\n')
    }
    const lines: string[] = []
    const customLogger = createLogger('silent')
    customLogger.warnOnce = (line) => void lines.push(line)
    const { plugins } = await resolveConfig({ root, configFile: false, customLogger, plugins: [pyreon(), zeroPlugin({ mode: 'ssr', routeRules })] }, command)
    const { buildStart } = plugins.find(({ name }) => name === 'pyreon-zero') as unknown as { buildStart: () => Promise<void> }
    await buildStart()

    return lines.filter((line) => line.includes('routeRules'))
  }

  it.each(['serve', 'build'] as const)('`vite %s` stops for `frame`, and warns for the others', async (command) => {
    await expect(start(command, { '/(admin)/roles': { frame: 'deny' } })).rejects.toThrow(`[Pyreon] ${problem('/(admin)/roles', '(admin)', '"/roles"')}`)
    expect(await start(command, { '/(admin)/roles': { renderMode: 'ssr' } })).toEqual([`[Pyreon] ${problem('/(admin)/roles', '(admin)', '"/roles"')}`])
    expect(await start(command, { '/roles': { frame: 'deny' }, '/(old)/roles': { frame: 'deny' } })).toEqual([])
  })
})
