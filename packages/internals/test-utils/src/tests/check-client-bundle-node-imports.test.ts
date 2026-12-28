// A page that imports `useSession` or `useNonce` from zero did not load in dev:
// the entry reached `node:async_hooks` through two other packages, and the
// check followed only the files of the package it looked at.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkEntries } from '../../../../../scripts/check-client-bundle-node-imports'

let root = ''

/** A workspace whose packages are given as `{ 'a/src/index.ts': source }`; every `src/*.ts` is an entry. */
function workspace(files: Record<string, string>, exports: Record<string, Record<string, unknown>> = {}): string {
  root = mkdtempSync(join(tmpdir(), 'node-imports-'))
  const entries = new Map<string, Record<string, unknown>>()
  for (const [path, source] of Object.entries(files)) {
    const file = join(root, 'packages', 'group', path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
    const [name = '', , base = ''] = path.split('/')
    const own = entries.get(name) ?? {}
    const entry = base.replace(/\.tsx?$/, '')
    own[entry === 'index' ? '.' : `./${entry}`] = { bun: `./src/${base}`, import: `./lib/${entry}.js` }
    entries.set(name, own)
  }
  for (const [name, own] of entries) {
    writeFileSync(
      join(root, 'packages', 'group', name, 'package.json'),
      JSON.stringify({ name: `@x/${name}`, exports: { ...own, ...exports[name] } }),
    )
  }

  return root
}

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('checkEntries', () => {
  it('follows the imports of other packages', () => {
    workspace({
      'app/src/session.ts': "import { locals } from '@x/server'\nexport const useSession = locals",
      'server/src/index.ts': "export { locals } from './internal'",
      'server/src/internal.ts': "import { scope } from '@x/runtime/scope'\nexport const locals = scope",
      'runtime/src/scope.ts': "import { AsyncLocalStorage } from 'node:async_hooks'\nexport const scope = AsyncLocalStorage",
    })
    const { reaches } = checkEntries(root, { '@x/server': 's', '@x/server/internal': 's', '@x/runtime/scope': 's' })
    expect(reaches).toEqual([
      {
        entry: '@x/app/session',
        way: [
          'packages/group/app/src/session.ts',
          'packages/group/server/src/index.ts',
          'packages/group/server/src/internal.ts',
          'packages/group/runtime/src/scope.ts',
          'node:async_hooks',
        ],
      },
    ])
  })

  it('does not follow types, dynamic imports, or an import in a string', () => {
    workspace({
      'app/src/index.ts': [
        "import type { Scope } from './node'",
        "import { type Other } from './node'",
        "export type { Scope } from './node'",
        "export const load = () => import('./node')",
        "export const help = `\n  import { x } from 'node:fs'\n`",
      ].join('\n'),
      'app/src/node.ts': "import 'fs'\nexport type Scope = 1\nexport type Other = 1",
    })
    const { clean, reaches } = checkEntries(root, {})
    expect(clean).toEqual(['@x/app'])
    expect(reaches.map(({ entry }) => entry)).toEqual(['@x/app/node'])
  })

  it('reads the entry a browser gets', () => {
    workspace(
      { 'app/src/index.ts': "import 'node:fs'", 'app/src/browser.ts': 'export {}' },
      { app: { '.': { bun: './src/index.ts', browser: './lib/browser.js', import: './lib/index.js' } } },
    )
    expect(checkEntries(root, {}).reaches).toEqual([])
  })

  it('names an entry of the list that reaches no Node module, or is gone', () => {
    workspace({ 'app/src/index.ts': 'export {}' })
    expect(checkEntries(root, { '@x/app': 'clean', '@x/gone': 'gone' }).stale).toEqual(['@x/app', '@x/gone'])
  })

  it('fails when the source of an entry is not found', () => {
    workspace({ 'app/src/index.ts': 'export {}' }, { app: { './moved': { import: './lib/moved.js' } } })
    expect(() => checkEntries(root, {})).toThrow('@x/app/moved: no source found for ./lib/moved.js.')
  })
})
