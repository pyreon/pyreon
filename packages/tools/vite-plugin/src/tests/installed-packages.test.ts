// Which `@pyreon/*` packages a dev server leaves out of Vite's pre-bundle: all that are installed for the app, listed or not.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { UserConfig } from 'vite'
import pyreon from '../index'

let top: string

const write = (path: string, manifest: object): void => {
  mkdirSync(dirname(join(top, path)), { recursive: true })
  writeFileSync(join(top, path), JSON.stringify(manifest))
}

const install = (folder: string, ...names: string[]): void => {
  for (const name of names) write(`${folder}/node_modules/@pyreon/${name}/package.json`, { name: `@pyreon/${name}`, version: '1.0.0' })
}

const optimizeDeps = (root: string, options?: Parameters<typeof pyreon>[0]): { exclude: string[]; include: string[] } => {
  const config = pyreon(options).config as unknown as (user: UserConfig, env: { command: string }) => UserConfig
  const { exclude, include } = config({ root: join(top, root) }, { command: 'serve' }).optimizeDeps!

  return { exclude: exclude!.toSorted(), include: include! }
}

const leftOut = (root: string, options?: Parameters<typeof pyreon>[0]): string[] => optimizeDeps(root, options).exclude

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-installed-')))
})

afterEach(() => rmSync(top, { recursive: true, force: true }))

it('a package that nobody listed', () => {
  install('.', 'core', 'reactivity', 'runtime-dom')
  write('package.json', { dependencies: { '@pyreon/runtime-dom': '1.0.0', dayjs: '1.0.0' } })
  expect(leftOut('.')).toEqual(['@pyreon/core', '@pyreon/reactivity', '@pyreon/runtime-dom'])
})

it('the package of a compat layer that nobody listed', () => {
  install('.', 'core', 'react-compat')
  write('package.json', {})
  expect(leftOut('.', { compat: 'react' })).toEqual(expect.arrayContaining(['@pyreon/core', '@pyreon/react-compat', 'react']))
})

it('in a workspace, the packages of the app and the ones further up', () => {
  install('.', 'core', 'store')
  install('apps/web', 'charts', 'core')
  write('apps/web/package.json', { dependencies: { '@pyreon/charts': '1.0.0' } })
  expect(leftOut('apps/web')).toEqual(['@pyreon/charts', '@pyreon/core', '@pyreon/store'])
})

it("without a node_modules folder (Yarn Plug'n'Play), the ones that package.json lists, also for a root below it", () => {
  write('package.json', { dependencies: { '@pyreon/core': '1.0.0' }, devDependencies: { '@pyreon/vite-plugin': '1.0.0' }, peerDependencies: { '@pyreon/store': '1.0.0', react: '19.0.0' } })
  mkdirSync(join(top, 'src'))
  expect(leftOut('src')).toEqual(['@pyreon/core', '@pyreon/store', '@pyreon/vite-plugin'])
})

// Both give each package a folder in a store, with links to what it lists beside it. The app has links to what it lists.
describe.each([['pnpm', '.pnpm'], ["Bun's isolated install", '.bun']])('with %s', (_, store) => {
  const home = (name: string): string => join(top, 'node_modules', store, `${name.replace('/', '+')}@1.0.0`, 'node_modules')
  const link = (name: string, into: string): void => {
    mkdirSync(dirname(join(into, name)), { recursive: true })
    symlinkSync(join(home(name), name), join(into, name), 'dir')
  }
  const DRAG = '@atlaskit/pragmatic-drag-and-drop'
  const uses: Record<string, string[]> = {
    '@pyreon/zero': ['@pyreon/core'],
    '@pyreon/core': ['@pyreon/reactivity'],
    '@pyreon/reactivity': [],
    '@acme/ui': ['@acme/board', '@pyreon/core'],
    '@acme/board': ['@pyreon/dnd'],
    '@pyreon/dnd': [DRAG, '@pyreon/core'],
    [DRAG]: ['bind-event-listener'],
    'bind-event-listener': [],
  }

  beforeEach(() => {
    const dependencies = (names: string[]) => ({ dependencies: Object.fromEntries(names.map((name) => [name, '1.0.0'])) })
    for (const [name, names] of Object.entries(uses)) {
      mkdirSync(join(home(name), name), { recursive: true })
      writeFileSync(join(home(name), name, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...dependencies(names) }))
    }
    for (const [name, names] of Object.entries(uses)) for (const each of names) link(each, home(name))
    const listed = ['@acme/ui', '@pyreon/zero']
    for (const name of listed) link(name, join(top, 'node_modules'))
    write('package.json', dependencies(listed))
  })

  it('the ones behind another package, of Pyreon or not', () => {
    const { exclude, include } = optimizeDeps('.')
    expect(exclude).toEqual(['@pyreon/core', '@pyreon/dnd', '@pyreon/reactivity', '@pyreon/zero'])
    expect(include).toEqual([`@acme/ui > @acme/board > @pyreon/dnd > ${DRAG} > bind-event-listener`])
  })

  it('a file that Vite bundled ahead finds what a library inside it brought', async () => {
    const plugin = pyreon()
    ;(plugin.config as unknown as (user: UserConfig, env: { command: string }) => void)({ root: top }, { command: 'serve' })
    const ui = join(home('@acme/ui'), '@acme/ui/index.js')
    const board = join(home('@acme/board'), '@acme/board/index.js')
    const shared = join(top, 'node_modules/.vite/deps/shared.js')
    const app = join(top, 'src/app.tsx')
    const depsOptimizer = {
      isOptimizedDepFile: (file: string) => file.startsWith(dirname(shared)),
      metadata: { depInfoList: [{ file: join(dirname(shared), '@acme_ui.js'), src: ui }, { file: join(dirname(shared), '@acme_board.js'), src: board }, { file: shared }] },
    }
    const askedFrom = async (importer: string, environment?: object): Promise<string | undefined> => {
      const context = { environment, resolve: (_id: string, from: string) => ({ id: from }) }
      const resolveId = plugin.resolveId as unknown as (this: object, id: string, from: string, how: object) => Promise<{ id: string } | null | undefined>

      return (await resolveId.call(context, '@pyreon/dnd', importer, {}))?.id
    }
    // Vite's own resolver finds nothing from any of these files.
    const config = { resolve: { conditions: [] } }
    const browser = { mode: 'dev', config, depsOptimizer }
    const inStore = join(home('@pyreon/dnd'), '@pyreon/dnd/package.json')
    // What two libraries share, and the file of a library that Vite asks from in place of the bundled one.
    expect(await askedFrom(shared, browser)).toBe(inStore)
    expect(await askedFrom(ui, browser)).toBe(inStore)
    // This library sees it itself.
    expect(await askedFrom(board, browser)).toBeUndefined()
    // A build does not find it for these either: a file of the app, and an installed one that is not bundled ahead.
    expect(await askedFrom(app, browser)).toBeUndefined()
    expect(await askedFrom(join(dirname(ui), 'server.js'), browser)).toBeUndefined()
    // The server's environment bundles nothing ahead, and neither does a build.
    for (const environment of [{ mode: 'dev', config }, { mode: 'build', config }]) expect(await askedFrom(ui, environment)).toBeUndefined()
  })
})
