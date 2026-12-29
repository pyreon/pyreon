/**
 * `mode: 'auto'` and the favicon by convention ask the folder of the app, which
 * is Vite's `root`: the tests run from the folder of this package, never from
 * the folder of the app they look at.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { type Plugin, resolveConfig } from 'vite'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { autoModeLine, autoModeOf } from '../auto-mode'
import { onlyInFolder, projectFolder } from '../project-folder'
import type { ZeroConfig } from '../types'
import { type ZeroUserConfig, zeroPlugin } from '../vite-plugin'

const PAGE = 'export default function Page() { return null }'
const API = 'export function GET() { return new Response("ok") }'
const made: string[] = []

function app(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'zero-auto-mode-'))
  made.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }

  return root
}

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** The names of zero's plugins that Vite runs in `root`. */
async function pluginsIn(root: string, zero: ZeroUserConfig): Promise<string[]> {
  const { plugins } = await resolveConfig({ root, configFile: false, logLevel: 'silent', plugins: [pyreon(), zeroPlugin(zero)] }, 'build')

  return plugins.map(({ name }) => name).filter((name) => name.startsWith('pyreon-zero'))
}

describe('what makes an app need a server', () => {
  const only = { 'src/routes/index.tsx': PAGE }

  it.each<[string, Record<string, string>, string | undefined]>([
    ['an API route', { 'src/routes/api/hello.ts': API }, 'src/routes/api/hello.ts is an API route'],
    [
      'a server action',
      { 'src/send.ts': `import { defineAction } from '@pyreon/zero/actions'\nexport const send = defineAction(async () => 1)\n` },
      'src/send.ts defines a server action',
    ],
    [
      'a server island',
      { 'src/Cart.tsx': `import { serverIsland } from '@pyreon/server'\nexport const Cart = serverIsland('cart', () => null)\n` },
      'src/Cart.tsx has a server island',
    ],
  ])('%s, although every page is static', (_, files, because) => {
    const auto = autoModeOf(app({ ...only, ...files }), {})
    expect(auto).toEqual({ mode: 'ssr', pages: 1, because })
    expect(autoModeLine(auto)).toContain(`(1 page route(s) scanned, and ${because}, which needs a server; `)
  })

  it('a page with a loader', () => {
    expect(autoModeOf(app({ 'src/routes/index.tsx': `${PAGE}\nexport const loader = () => 1` }), {})).toEqual({ mode: 'ssr', pages: 1 })
  })

  it('not static pages, a page in a nested `api` folder, or a server action in a test', () => {
    const root = app({
      ...only,
      'src/routes/docs/api/x.ts': PAGE,
      'src/send.test.ts': `import { defineAction } from '@pyreon/zero/actions'\nexport const send = defineAction(async () => 1)\n`,
      'src/note.ts': '// serverIsland from "@pyreon/server" is not used here',
    })
    expect(autoModeOf(root, {})).toEqual({ mode: 'ssg', pages: 2 })
  })

  it('with an adapter that deploys only files, just the pages decide', () => {
    const files = { ...only, 'src/routes/api/hello.ts': API }
    expect(autoModeOf(app(files), { adapter: 'static' })).toEqual({ mode: 'ssg', pages: 1 })
    expect(autoModeOf(app({ ...files, 'src/routes/live.tsx': `${PAGE}\nexport const loader = () => 1` }), { adapter: 'static' }).mode).toBe('ssr')
  })
})

describe('the plugins of the folder that Vite builds', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<[string, Record<string, string>, boolean]>([
    ['an app with an API route has a server', { 'src/routes/index.tsx': PAGE, 'src/routes/api/hello.ts': API }, true],
    ['an app with a server page has a server', { 'src/routes/index.tsx': `${PAGE}\nexport const guard = () => true` }, true],
    ['a static app has none', { 'src/routes/index.tsx': PAGE }, false],
  ])("mode 'auto': %s", async (_, files, served) => {
    const root = app(files)
    const names = await pluginsIn(root, { mode: 'auto' })
    expect(names.includes('pyreon-zero-ssr')).toBe(served)
    expect(names).toContain('pyreon-zero-ssg')
    // One set of plugins, the same as with the mode written down.
    expect(names).toEqual(await pluginsIn(root, { mode: served ? 'ssr' : 'ssg' }))
    // A root relative to the folder of the command, as in `vite build apps/web`.
    expect(await pluginsIn(relative(process.cwd(), root), { mode: 'auto' })).toEqual(names)
    // Said once per list of plugins, although many plugins ask.
    expect(vi.mocked(console.log).mock.calls.filter(([line]) => String(line).includes("mode: 'auto'"))).toHaveLength(2)
  })

  it.each<[string, Record<string, string>, string | undefined]>([
    ['src/favicon.svg', { 'src/favicon.svg': '<svg/>' }, 'src/favicon.svg'],
    ['src/favicon.png', { 'src/favicon.png': 'png' }, 'src/favicon.png'],
    ['src/favicon.svg before src/favicon.png', { 'src/favicon.png': 'png', 'src/favicon.svg': '<svg/>' }, 'src/favicon.svg'],
    ['no favicon', {}, undefined],
  ])('the favicon by convention: %s', async (_, files, source) => {
    const root = app({ 'src/routes/index.tsx': PAGE, ...files })
    const count = async (zero: ZeroUserConfig) => (await pluginsIn(root, zero)).filter((name) => name === 'pyreon-zero-favicon').length
    expect(await count({ mode: 'spa' })).toBe(source === undefined ? 0 : 1)
    expect(await count({ mode: 'auto' })).toBe(source === undefined ? 0 : 1)
    expect(await count({ mode: 'spa', favicon: false })).toBe(0)
    expect(await count({ mode: 'spa', favicon: { source: 'brand.svg' } })).toBe(1)
  })
})

describe('onlyInFolder', () => {
  const asked = (own: Plugin['apply'], command: 'build' | 'serve', isFor: boolean): unknown => {
    const roots: string[] = []
    const plugin = onlyInFolder({ name: 'p', ...(own === undefined ? {} : { apply: own }) }, (root) => roots.push(root) > 0 && isFor)
    const applies = (plugin.apply as (config: object, env: object) => unknown)({ root: 'apps/web' }, { command, mode: 'production' })
    if (applies === true) expect(roots).toEqual([join(process.cwd(), 'apps/web')])

    return applies
  }

  it('keeps what the plugin says about the command', () => {
    expect(asked(undefined, 'serve', true)).toBe(true)
    expect(asked(undefined, 'serve', false)).toBe(false)
    expect(asked('build', 'build', true)).toBe(true)
    expect(asked('build', 'serve', true)).toBe(false)
    expect(asked((_, { command }) => command === 'serve', 'serve', true)).toBe(true)
    expect(asked((_, { command }) => command === 'serve', 'build', true)).toBe(false)
  })

  it('the folder is where the command runs when the config names none', () => {
    expect(projectFolder({} satisfies ZeroConfig)).toBe(process.cwd())
    expect(projectFolder({ root: '' })).toBe(process.cwd())
    expect(projectFolder({ root: '/srv/app' })).toBe('/srv/app')
  })
})
