// Which `@pyreon/*` packages a dev server leaves out of Vite's pre-bundle: all that are installed for the app, listed or not.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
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

const leftOut = (root: string, options?: Parameters<typeof pyreon>[0]): string[] => {
  const config = pyreon(options).config as unknown as (user: UserConfig, env: { command: string }) => UserConfig

  return config({ root: join(top, root) }, { command: 'serve' }).optimizeDeps!.exclude!.toSorted()
}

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
