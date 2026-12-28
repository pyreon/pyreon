/**
 * `"@pyreon/core": "catalog:"` names no version: the root of the workspace has it. So `pyreon upgrade` raises it there, and
 * migrates the code of all packages in the same run.
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { upgrade, type UpgradeOptions } from '../upgrade'

/** `runtime-dom-render-to-mount` of 0.54 changes it. */
const OLD = `import { render } from '@pyreon/runtime-dom'\nrender(null, document.body)\n`
const NEW = OLD.replaceAll('render', 'mount')
const TO = '0.54.0'

let root: string

const write = (path: string, content: string | object): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`)
}

const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const json = (path: string): unknown => JSON.parse(read(path))
const deps = (range: string, name = '@pyreon/runtime-dom'): object => ({ dependencies: { [name]: range } })

function run({ folder = '', ...options }: UpgradeOptions & { folder?: string } = {}): { code: number; text: string } {
  const lines: string[] = []
  for (const to of ['log', 'error'] as const) vi.spyOn(console, to).mockImplementation((text) => void lines.push(String(text)))
  const code = upgrade({ cwd: join(root, folder), to: TO, ...options })

  return { code, text: lines.join('\n') }
}

const runJson = (options: UpgradeOptions & { folder?: string } = {}): Record<string, unknown> => JSON.parse(run({ ...options, json: true }).text) as Record<string, unknown>

/** What `run` prints between a line and the next empty one. */
const under = (text: string, heading: string): string[] => {
  const lines = text.split('\n')
  const at = lines.findIndex((line) => line.trim().startsWith(heading))
  expect(at, `${heading} in\n${text}`).toBeGreaterThan(-1)

  return lines.slice(at, lines.indexOf('', at)).map((line) => line.trim())
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-catalogs-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

/** Two members that ask for the catalog. */
function writeMembers(range = 'catalog:'): void {
  for (const folder of ['apps/web', 'packages/ui']) {
    write(`${folder}/package.json`, { name: folder.slice(folder.indexOf('/') + 1), ...deps(range) })
    write(`${folder}/src/a.ts`, OLD)
  }
}

const GLOBS = ['apps/*', 'packages/*']
const PNPM = `packages:\n  - 'apps/*'\n  - 'packages/*'\n`

describe('where a catalog is written', () => {
  const inBun = (catalog: object, catalogs: object): [string, object][] => [
    ['workspaces', { workspaces: { packages: GLOBS, ...catalog, ...catalogs } }],
    ['the top level', { workspaces: GLOBS, ...catalog, ...catalogs }],
  ]

  it.each(inBun({ catalog: { '@pyreon/runtime-dom': '^0.53.0', left: '1.0.0' } }, {}))('Bun, in %s: raised there, and the code of all members with it', (_, manifest) => {
    write('package.json', { name: 'shop', ...manifest })
    writeMembers()
    const before = [read('package.json'), read('apps/web/package.json')]
    const dry = run()
    expect(dry.code).toBe(0)
    expect(under(dry.text, 'package.json, catalog')).toEqual(['package.json, catalog', '@pyreon/runtime-dom  ^0.53.0 → ^0.54.0'])
    expect([read('package.json'), read('apps/web/package.json'), read('apps/web/src/a.ts')]).toEqual([...before, OLD])

    const { code, text } = run({ write: true })
    expect(code).toBe(0)
    expect(text).toContain('✓ Wrote package.json. Now run your install to apply:')
    expect(read('package.json')).toBe(before[0]!.replace('^0.53.0', '^0.54.0'))
    expect(read('apps/web/package.json')).toBe(before[1])
    expect([read('apps/web/src/a.ts'), read('packages/ui/src/a.ts')]).toEqual([NEW, NEW])
    expect(run().text).toContain('Every @pyreon/* version in the packages of this workspace and in the catalogs they use is already on 0.54.0.')
  })

  it.each(inBun({}, { catalogs: { next: { '@pyreon/runtime-dom': '~0.53.0' }, other: { '@pyreon/runtime-dom': '0.52.0' } } }))(
    'Bun, a named one in %s: only the one that is used',
    (_, manifest) => {
      write('package.json', manifest)
      writeMembers('catalog:next')
      expect(under(run({ write: true }).text, 'package.json, catalog')).toEqual(['package.json, catalog `next`', '@pyreon/runtime-dom  ~0.53.0 → ~0.54.0'])
      expect(read('package.json')).toBe(`${JSON.stringify(manifest, null, 2).replace('~0.53.0', '~0.54.0')}\n`)
      expect(read('packages/ui/src/a.ts')).toBe(NEW)
    },
  )

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('pnpm, with %s: only the range changes in its file', (_, end) => {
    const yaml = [
      '# the workspace',
      'packages:',
      "  - 'apps/*'",
      '  - "packages/*"',
      '',
      'catalogMode: strict',
      'catalog:',
      '  # the framework',
      "  '@pyreon/core': ^0.53.0 # one version for all",
      `  "@pyreon/runtime-dom":   '0.53.0'  # pinned`,
      '',
      '  left: ^1.0.0',
      '  "right": ">=2 <3"',
      'catalogs:',
      '    next:',
      '        react: 19.0.0',
      `        '@pyreon/runtime-dom': "~0.52.0"`,
      '    old:',
      "        '@pyreon/runtime-dom': 0.50.0",
      'onlyBuiltDependencies:',
      '  - esbuild',
      '',
    ].join(end)
    write('pnpm-workspace.yaml', yaml)
    write('package.json', { name: 'shop' })
    writeMembers()
    write('packages/ui/package.json', deps('catalog:next'))
    write('packages/core/package.json', deps('catalog:default', '@pyreon/core'))
    const { code, text } = run({ write: true })
    expect(code).toBe(0)
    expect(read('pnpm-workspace.yaml')).toBe(yaml.replace('^0.53.0 #', '^0.54.0 #').replace("'0.53.0'", "'0.54.0'").replace('~0.52.0', '~0.54.0'))
    expect(under(text, 'pnpm-workspace.yaml, catalog')).toEqual([
      'pnpm-workspace.yaml, catalog',
      '@pyreon/core         ^0.53.0 → ^0.54.0',
      '@pyreon/runtime-dom  0.53.0 → 0.54.0',
      'pnpm-workspace.yaml, catalog `next`',
      '@pyreon/runtime-dom  ~0.52.0 → ~0.54.0',
    ])
    expect([read('apps/web/src/a.ts'), read('packages/ui/src/a.ts')]).toEqual([NEW, NEW])
  })

  it('both files, for Bun and for pnpm: both are raised, from the lower one', () => {
    write('package.json', { workspaces: GLOBS, catalog: { '@pyreon/runtime-dom': '^0.54.0' } })
    write('pnpm-workspace.yaml', `${PNPM}catalog:\n  '@pyreon/runtime-dom': ^0.53.0\n`)
    writeMembers()
    expect(run({ write: true }).text).toContain('Wrote pnpm-workspace.yaml.')
    expect(read('pnpm-workspace.yaml')).toContain("'@pyreon/runtime-dom': ^0.54.0")
    expect(read('apps/web/src/a.ts')).toBe(NEW)
  })
})

describe('a file that is read line by line', () => {
  it.each([
    ['a map in one line', `catalog: { '@pyreon/core': ^0.53.0 }`, `catalog: { '@pyreon/core': ^0.53.0 }`],
    ['a map in one line below a name', `catalogs:\n  next: { '@pyreon/core': ^0.53.0 }`, `next: { '@pyreon/core': ^0.53.0 }`],
    ['an anchor', `catalog: &all\n  '@pyreon/core': ^0.53.0`, 'catalog: &all'],
    ['an alias', `catalog:\n  '@pyreon/core': *version`, `'@pyreon/core': *version`],
    ['a merge', `catalog:\n  <<: *all\n  '@pyreon/core': ^0.53.0`, '<<: *all'],
    ['a tab', `catalog:\n\t'@pyreon/core': ^0.53.0`, `'@pyreon/core': ^0.53.0`],
    ['a text over several lines', `catalog:\n  '@pyreon/core': >-\n    ^0.53.0`, `'@pyreon/core': >-`],
    ['a range in the next line', `catalog:\n  '@pyreon/core':\n    ^0.53.0`, `'@pyreon/core':`],
    ['an entry without a catalog', `catalogs:\n  '@pyreon/core': ^0.53.0`, `'@pyreon/core': ^0.53.0`],
  ])('%s ends the command, with the line and what to write', (_, catalog, line) => {
    const yaml = `${PNPM}${catalog}\n`
    write('pnpm-workspace.yaml', yaml)
    write('package.json', deps('^0.53.0'))
    writeMembers()
    const at = yaml.split('\n').findIndex((l) => l.trim() === line) + 1
    const { code, text } = run({ write: true })
    expect(code).toBe(1)
    expect(text.replaceAll(/\s+/g, ' ')).toContain(`pnpm-workspace.yaml:${at}: this command reads a catalog line by line and cannot read \`${line}\`. Write one package on each line`)
    expect([read('pnpm-workspace.yaml'), json('package.json'), read('apps/web/src/a.ts')]).toEqual([yaml, deps('^0.53.0'), OLD])
    expect(runJson({ write: true })).toMatchObject({ ok: false, reason: 'stopped', changes: [] })
  })

  it('a file without a Pyreon package is not looked at', () => {
    write('pnpm-workspace.yaml', `${PNPM}catalog: { react: 19.0.0 }\n`)
    write('package.json', deps('^0.53.0'))
    expect(run({ write: true }).code).toBe(0)
    expect(json('package.json')).toEqual(deps('^0.54.0'))
  })
})

describe('the packages of the workspace', () => {
  const catalog = (range = '^0.53.0'): object => ({ workspaces: { packages: [...GLOBS, '!packages/old'], catalog: { '@pyreon/runtime-dom': range } } })

  it('with versions of its own, with no version, in a folder no glob names: each one is raised or named', () => {
    write('package.json', { ...catalog(), devDependencies: { '@pyreon/lint': '^0.53.0' } })
    write('scripts/a.ts', OLD)
    writeMembers()
    write('packages/own/package.json', { name: 'own', ...deps('0.52.0') })
    write('packages/own/a.ts', OLD)
    write('packages/hoisted/package.json', { name: 'hoisted' })
    write('packages/hoisted/a.ts', OLD)
    write('packages/server/package.json', { name: 'server' })
    write('packages/server/a.ts', `import { render } from './render'\nrender(null)\n`)
    // The glob `shops/eu-*` is one this command cannot match; the `catalog:` says it is a member.
    write('shops/eu-1/package.json', { name: 'eu', peerDependencies: { '@pyreon/runtime-dom': 'catalog:' } })
    write('shops/eu-1/a.ts', OLD)
    write('packages/old/package.json', deps('^0.53.0'))
    write('packages/old/a.ts', OLD)
    write('example/package.json', deps('^0.53.0'))
    write('example/a.ts', OLD)
    const out = runJson()
    expect(out).toMatchObject({
      ok: true,
      packages: [
        { file: 'package.json', from: '0.53.0' },
        { file: 'apps/web/package.json', from: '0.53.0' },
        { file: 'packages/hoisted/package.json', from: '0.52.0' },
        { file: 'packages/own/package.json', from: '0.52.0' },
        { file: 'packages/ui/package.json', from: '0.53.0' },
        { file: 'shops/eu-1/package.json', from: '0.53.0' },
      ],
      changes: [
        { name: '@pyreon/runtime-dom', from: '^0.53.0', to: '^0.54.0', file: 'package.json', catalog: 'default' },
        { name: '@pyreon/lint', from: '^0.53.0', to: '^0.54.0', file: 'package.json' },
        { name: '@pyreon/runtime-dom', from: '0.52.0', to: '0.54.0', file: 'packages/own/package.json' },
      ],
      notRaised: ['example/package.json', 'packages/old/package.json'],
      noVersion: [],
    })
    const { code, text } = run({ write: true })
    expect(code).toBe(1)
    expect(text).toContain('Wrote package.json, packages/own/package.json.')
    expect(text).toContain('this run takes the 6 packages of the workspace that use @pyreon/* to 0.54.0. The codemods start from the version each one is on:\n    0.53.0\n      package.json\n')
    expect(json('package.json')).toEqual({ ...catalog('^0.54.0'), devDependencies: { '@pyreon/lint': '^0.54.0' } })
    expect(json('packages/own/package.json')).toEqual({ name: 'own', ...deps('0.54.0') })
    const migrated = ['scripts', 'apps/web/src', 'packages/ui/src', 'packages/own', 'packages/hoisted', 'shops/eu-1']
    expect(migrated.map((f) => read(`${f}/a.ts`))).toEqual(migrated.map(() => NEW))
    expect([read('packages/old/a.ts'), read('example/a.ts')]).toEqual([OLD, OLD])
  })

  it('a codemod reads only the packages that come from before it', () => {
    write('package.json', catalog('^0.54.0'))
    writeMembers()
    write('packages/ui/package.json', { name: 'ui', ...deps('^0.53.0') })
    const { text } = run({ write: true })
    expect([read('apps/web/src/a.ts'), read('packages/ui/src/a.ts')]).toEqual([OLD, NEW])
    expect(under(text, 'packages:').slice(1)).toEqual(['0.54.0', 'apps/web/package.json', '0.53.0', 'packages/ui/package.json'])
  })

  it('all on one version: one line says so', () => {
    write('package.json', catalog())
    writeMembers()
    expect(under(run().text, 'packages:')).toEqual([
      'packages: this run takes the 2 packages of the workspace that use @pyreon/* to 0.54.0. The codemods start from 0.53.0 in all of them.',
    ])
  })

  it('a place that several packages use is one line, in the package that has it', () => {
    write('package.json', { workspaces: { packages: GLOBS, catalog: { '@pyreon/http': '^0.59.0' } } })
    write('node_modules/@pyreon/http/package.json', { name: '@pyreon/http', version: '0.59.0', types: './index.d.ts' })
    write('node_modules/@pyreon/http/index.d.ts', 'export interface RequestOptions { timeout?: number }\nexport declare function request(url: string, options?: RequestOptions): void\n')
    write('packages/api/package.json', { name: 'api', ...deps('catalog:', '@pyreon/http') })
    write('packages/api/a.ts', `export const slow = () => ({ timeout: 9 })\n`)
    for (const app of ['apps/shop', 'apps/staff']) {
      write(`${app}/package.json`, { name: app.slice(5), ...deps('catalog:', '@pyreon/http') })
      write(`${app}/a.ts`, `import { request } from '@pyreon/http'\nimport { slow } from '../../packages/api/a'\nrequest('/', slow())\nrequest('/', { timeout: 5 })\n`)
    }
    const { codemods } = JSON.parse(run({ to: '0.60.0', json: true }).text) as { codemods: { id: string; files: string[]; byHand: { path: string; line: number; message: string }[] }[] }
    expect(codemods.find(({ id }) => id === 'one-name-per-concept')).toMatchObject({
      files: ['apps/shop/a.ts', 'apps/staff/a.ts'],
      byHand: [{ path: 'packages/api/a.ts', line: 1, message: expect.stringContaining('Seen in 2 places: apps/shop/a.ts:3, apps/staff/a.ts:3') as string }],
    })
  })

  it('--exact pins in the catalog too; without --to the highest version of the workspace is the target', () => {
    write('package.json', catalog())
    writeMembers()
    write('packages/ui/package.json', { name: 'ui', ...deps('^0.54.0') })
    expect(run({ to: undefined, exact: true, write: true }).code).toBe(0)
    expect([json('package.json'), json('packages/ui/package.json')]).toEqual([catalog('0.54.0'), { name: 'ui', ...deps('0.54.0') }])
    expect(read('apps/web/src/a.ts')).toBe(NEW)
  })

  it('a range that stays, and an entry the catalog does not have, are named with their package', () => {
    write('package.json', { workspaces: { packages: GLOBS, catalog: { '@pyreon/runtime-dom': '^0.53.0', '@pyreon/form': 'latest' } } })
    write('node_modules/@pyreon/form/package.json', { name: '@pyreon/form', version: '0.53.0' })
    write('apps/web/package.json', { dependencies: { '@pyreon/runtime-dom': 'catalog:', '@pyreon/form': 'catalog:', '@pyreon/http': 'catalog:', '@pyreon/zero': 'workspace:*' } })
    const { text } = run()
    expect(text).toContain('update these: @pyreon/form (`latest`).')
    expect(text).toContain('not compared, because the range names no version: apps/web: @pyreon/http (`catalog:`)\n')
    expect(runJson()).toMatchObject({ toUpdate: ['@pyreon/form'], notCompared: ['apps/web: @pyreon/http'] })
  })
})

describe('in the folder of a member', () => {
  it.each(['catalog:', 'catalog:next'])('%s: nothing is changed, and the command to copy goes to the root', (range) => {
    write('package.json', { workspaces: { packages: GLOBS, catalog: { '@pyreon/runtime-dom': '^0.53.0' }, catalogs: { next: { '@pyreon/runtime-dom': '^0.53.0' } } } })
    writeMembers(range)
    const { code, text } = run({ folder: 'apps/web', write: true })
    expect(code).toBe(1)
    expect(text).toContain('The @pyreon/* versions of this package are in a catalog, in ../../package.json,')
    expect(text).toContain('cd ../.. && npx @pyreon/cli@latest upgrade --to 0.54.0 --write')
    expect(read('apps/web/src/a.ts')).toBe(OLD)
    expect(runJson({ folder: 'apps/web' })).toMatchObject({ ok: false, reason: 'no-version', changes: [], command: 'cd ../.. && npx @pyreon/cli@latest upgrade --to 0.54.0 --write' })
  })

  it('a member with only versions of its own can still be raised alone', () => {
    write('package.json', { workspaces: { packages: GLOBS, catalog: { '@pyreon/runtime-dom': '^0.53.0' } } })
    writeMembers('^0.53.0')
    expect(run({ folder: 'apps/web', write: true }).code).toBe(0)
    expect([read('apps/web/src/a.ts'), read('packages/ui/src/a.ts')]).toEqual([NEW, OLD])
  })

  it('no catalog above has a Pyreon package: it says what to do in this folder', () => {
    write('package.json', { workspaces: { packages: GLOBS, catalog: { react: '19.0.0' } } })
    writeMembers()
    expect(run({ folder: 'apps/web' }).text).toContain('Write the version you have now into it')
  })
})

it.skipIf(process.getuid?.() === 0)('one version file cannot be written: no version is raised, and the same command does the rest', () => {
  write('package.json', { workspaces: { packages: GLOBS, catalog: { '@pyreon/runtime-dom': '^0.53.0' } } })
  writeMembers()
  write('packages/ui/package.json', { name: 'ui', ...deps('^0.53.0') })
  const before = read('package.json')
  chmodSync(join(root, 'packages/ui/package.json'), 0o444)
  const { code, text } = run({ write: true })
  expect(code).toBe(1)
  expect(text).toContain('The versions are not raised, so once the file can be written the same command does the rest.')
  expect(read('package.json')).toBe(before)
  chmodSync(join(root, 'packages/ui/package.json'), 0o644)
  expect(run({ write: true }).code).toBe(0)
  expect([json('packages/ui/package.json'), read('package.json')]).toEqual([{ name: 'ui', ...deps('^0.54.0') }, before.replace('0.53.0', '0.54.0')])
})
