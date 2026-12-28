/**
 * `pyreon upgrade` in a folder with packages below it: it works on the versions and the code of ONE package. Raising the code of
 * `apps/web` but not its versions would leave an app that does not run.
 */
import * as childProcess from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readWorkspace } from '../nested-packages'
import { upgrade } from '../upgrade'

vi.mock('node:child_process', async (load) => {
  const real = await load<typeof childProcess>()

  return { ...real, execFileSync: vi.fn(real.execFileSync) }
})

/** The codemod `runtime-dom-render-to-mount` of 0.54 changes it. */
const OLD = `import { render } from '@pyreon/runtime-dom'\nrender(null, document.body)\n`
const NEW = OLD.replaceAll('render', 'mount')
const TO = '0.54.0'
const COMMAND = `npx @pyreon/cli@latest upgrade --to ${TO} --write`

// The scaffolder of this checkout. By path: the CLI does not depend on it, and its files are not under this `rootDir`.
const SCAFFOLD = join(import.meta.dirname, '../../../../zero/create-zero/src/scaffold.ts')
const { scaffold } = (await import(SCAFFOLD)) as { scaffold: (options: object) => Promise<void> }

let root: string

const write = (path: string, content: string | object): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
}

const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const deps = (range: string): object => ({ dependencies: { '@pyreon/runtime-dom': range } })

function run(options: { folder?: string; to?: string; write?: boolean; json?: boolean } = {}): { code: number; text: string } {
  const lines: string[] = []
  for (const to of ['log', 'error'] as const) vi.spyOn(console, to).mockImplementation((text) => void lines.push(String(text)))
  const { folder = '', ...rest } = options
  const code = upgrade({ cwd: join(root, folder), to: TO, ...rest })

  return { code, text: lines.join('\n') }
}

/** The lines under a heading of the report, up to the grey ones. */
const listed = (text: string): string[] => text.match(/^ {4}[\w/-]+\/package\.json$/gm)?.map((line) => line.trim()) ?? []

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-workspace-'))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('the monorepo that create-zero makes', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await scaffold({
      name: 'shop',
      targetDir: join(root, 'shop'),
      template: 'monorepo',
      renderMode: 'ssr-stream',
      adapter: 'node',
      features: ['forms'],
      packageStrategy: 'individual',
      integrations: [],
      aiTools: ['mcp'],
      compat: 'none',
      lint: false,
      typedRoutes: false,
    })
    root = join(root, 'shop')
    for (const path of ['package.json', 'apps/web/package.json', 'packages/ui/package.json']) {
      write(path, read(path).replaceAll(/("@pyreon\/[\w-]+": ")\^?\d[^"]*/g, '$1^0.53.0'))
    }
    write('apps/web/src/old.ts', OLD)
  })

  afterEach(() => {
    root = dirname(root)
  })

  it.each([
    ['with @pyreon/mcp in the root', true],
    ['with no @pyreon package in the root', false],
  ])('%s: the root leaves the app alone and names it; the command it prints migrates the app', (_, hasMcp) => {
    const manifest = JSON.parse(read('package.json')) as { devDependencies?: Record<string, string> }
    write('package.json', { ...manifest, devDependencies: hasMcp ? { '@pyreon/mcp': '^0.53.0' } : {} })
    const web = read('apps/web/package.json')
    const { code, text } = run({ write: true })
    // Not finished: there are packages to go on with.
    expect(code).toBe(1)
    expect(text).not.toContain('already on')
    expect(listed(text)).toEqual(['apps/web/package.json', 'packages/ui/package.json'])
    expect(text).toContain(COMMAND)
    expect(text.includes('in the other packages first, then your install')).toBe(hasMcp)
    expect(read('apps/web/src/old.ts')).toBe(OLD)
    expect(read('apps/web/package.json')).toBe(web)

    const inWeb = run({ folder: 'apps/web', write: true })
    expect(inWeb.code).toBe(0)
    expect(read('apps/web/src/old.ts')).toBe(NEW)
    expect(read('apps/web/package.json')).not.toContain('0.53.0')
    expect(listed(run().text)).toEqual(['packages/ui/package.json'])
    expect(run().code).toBe(1)
    run({ folder: 'packages/ui', write: true })
    expect(run().code).toBe(hasMcp ? 0 : 1)
  })
})

describe('which files belong to the folder', () => {
  it('not those of a package below it; a package.json that only sets the module type makes none', () => {
    write('package.json', deps('^0.53.0'))
    write('src/a.ts', OLD)
    write('src/cjs/package.json', { type: 'commonjs' })
    write('src/cjs/a.ts', OLD)
    write('named/package.json', { name: 'named' })
    write('named/a.ts', OLD)
    write('named-not/a.ts', OLD)
    write('dependent/package.json', deps('^0.53.0'))
    write('dependent/a.ts', OLD)
    write('conflict/package.json', '<<<<<<< HEAD\n{ "name": "x" }')
    write('conflict/a.ts', OLD)
    write('template/package.json', '{{#if x}}')
    write('template/a.ts', OLD)
    run({ write: true })
    const isNew = (path: string): boolean => read(path) === NEW
    expect(['src', 'src/cjs', 'named-not', 'template'].map((f) => isNew(`${f}/a.ts`))).toEqual([true, true, true, true])
    expect(['named', 'dependent', 'conflict'].map((f) => isNew(`${f}/a.ts`))).toEqual([false, false, false])
    const { nested, own } = readWorkspace(root)
    expect(nested.map((p) => p.folder)).toEqual(['conflict', 'dependent', 'named'])
    expect(own).toContain('named-not/a.ts')
    expect(nested[2]!.files).toEqual(['named/a.ts', 'named/package.json'])
  })

  it('also names a package that uses Pyreon without a version of its own, and no other', () => {
    write('package.json', deps('^0.53.0'))
    write('hoisted/package.json', { name: 'hoisted' })
    write('hoisted/a.ts', OLD)
    write('outer/package.json', { name: 'outer' })
    write('outer/inner/package.json', { name: 'inner', ...deps('^0.53.0') })
    write('outer/inner/a.ts', OLD)
    write('catalog/package.json', deps('catalog:'))
    write('linked/package.json', deps('workspace:*'))
    write('plain/package.json', { name: 'plain' })
    write('current/package.json', deps('^0.54.0'))
    const { text } = run({ json: true })
    expect(JSON.parse(text)).toMatchObject({
      ok: true,
      notRaised: ['outer/inner/package.json'],
      noVersion: ['catalog/package.json', 'hoisted/package.json'],
    })
    expect(run().text).toContain('not read: the package.json of these packages has no @pyreon/* version to start from')
  })
})

it('lists the files of the repository once, however many packages there are', () => {
  const listings = (): number => {
    vi.mocked(childProcess.execFileSync).mockClear()
    run()

    return vi.mocked(childProcess.execFileSync).mock.calls.length
  }
  write('package.json', deps('^0.53.0'))
  write('a.ts', OLD)
  const alone = listings()
  expect(alone).toBeGreaterThan(0)
  for (let i = 0; i < 12; i++) {
    write(`packages/p${i}/package.json`, { name: `p${i}` })
    write(`packages/p${i}/a.ts`, OLD)
  }
  expect(listings()).toBe(alone)
  vi.mocked(childProcess.execFileSync).mockClear()
  readWorkspace(root)
  expect(vi.mocked(childProcess.execFileSync).mock.calls.length).toBe(alone)
})

describe('a range without all three numbers', () => {
  it.each([['^0.53'], ['0.53.x'], ['0.53'], ['^0'], ['>=0.53 <1'], ['<1']])('%s is raised, and the code with it', (range) => {
    write('package.json', deps(range))
    write('node_modules/@pyreon/runtime-dom/package.json', { name: '@pyreon/runtime-dom', version: '0.53.0' })
    write('a.ts', OLD)
    expect(run({ write: true }).code).toBe(0)
    expect(read('a.ts')).toBe(NEW)
    expect(JSON.parse(read('package.json'))).toEqual(deps('^0.54.0'))
  })

  it.each([['latest'], ['*']])('%s starts at the installed version, also from a node_modules above; the range stays', (range) => {
    write('node_modules/@pyreon/runtime-dom/package.json', { name: '@pyreon/runtime-dom', version: '0.53.0' })
    write('app/package.json', deps(range))
    write('app/a.ts', OLD)
    const { code, text } = run({ folder: 'app', write: true })
    expect(code).toBe(0)
    expect(text).toContain(`update these: @pyreon/runtime-dom (\`${range}\`).`)
    expect(text).not.toContain('already on')
    expect(read('app/a.ts')).toBe(NEW)
    expect(JSON.parse(read('app/package.json'))).toEqual(deps(range))
    expect(JSON.parse(run({ folder: 'app', json: true }).text)).toMatchObject({ ok: true, changes: [], toUpdate: ['@pyreon/runtime-dom'] })
    write('node_modules/@pyreon/runtime-dom/package.json', { name: '@pyreon/runtime-dom', version: '0.54.0' })
    expect(run({ folder: 'app' }).text).toContain('already on 0.54.0')
  })

  it('without --to the highest start is the target', () => {
    write('package.json', { dependencies: { '@pyreon/core': '^0.54', '@pyreon/runtime-dom': '0.53.x' } })
    write('a.ts', OLD)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: root, write: true })).toBe(0)
    expect(JSON.parse(read('package.json'))).toEqual({ dependencies: { '@pyreon/core': '^0.54.0', '@pyreon/runtime-dom': '^0.54.0' } })
    expect(read('a.ts')).toBe(NEW)
  })
})

describe('"already on" needs a version that was compared', () => {
  it.each([
    ['a catalog', deps('catalog:')],
    ['a named catalog', deps('catalog:ui')],
    ['a workspace range', deps('workspace:*')],
    ['a file', deps('file:../runtime-dom-0.53.0')],
    ['an alias', deps('npm:@pyreon/runtime-dom@0.53.0')],
    ['a git address', deps('pyreon/runtime-dom#v0.53.0')],
    ['no Pyreon package', { name: 'app' }],
  ])('%s: it says so, and exits with 1', (_, manifest) => {
    write('package.json', manifest)
    write('a.ts', OLD)
    const { code, text } = run({ write: true })
    expect(code).toBe(1)
    expect(text).not.toContain('already on')
    expect(text).toContain('Nothing was changed.')
    expect(JSON.parse(read('package.json'))).toEqual(manifest)
    expect(text.includes('Write the version you have now into it')).toBe(JSON.stringify(manifest).includes('catalog:'))
    expect(read('a.ts')).toBe(OLD)
    expect(JSON.parse(run({ json: true }).text)).toMatchObject({ ok: false, reason: 'no-version', notRaised: [], noVersion: [] })
  })

  it.each([undefined, TO])('names what it did find (--to %s)', (to) => {
    const said = (manifest: object): string => {
      write('package.json', manifest)
      const lines: string[] = []
      vi.spyOn(console, 'error').mockImplementation((text) => void lines.push(String(text)))
      expect(upgrade({ cwd: root, to })).toBe(1)

      return lines.join('\n')
    }
    expect(said({ peerDependencies: { '@pyreon/core': '^0.53.0' } })).toContain('@pyreon/* only in peerDependencies or optionalDependencies (@pyreon/core)')
    expect(said({ optionalDependencies: { '@pyreon/core': '^0.53.0' } })).toContain('add the version you have now to devDependencies')
    expect(said(deps('latest'))).toContain('@pyreon/runtime-dom (`latest`). Install the project first')
    expect(said(deps('file:../x'))).toContain('no version to start from: @pyreon/runtime-dom (`file:../x`). Nothing')
    expect(said({ name: 'app' })).toContain('No @pyreon/* dependencies found')
  })

  it('the way it names for a catalog works', () => {
    write('package.json', deps('^0.53.0'))
    write('a.ts', OLD)
    expect(run({ write: true }).code).toBe(0)
    expect(read('a.ts')).toBe(NEW)
  })

  it('names what it did not compare next to what it did', () => {
    const dependencies = { '@pyreon/core': 'catalog:', '@pyreon/form': 'latest', '@pyreon/http': 'file:../http', '@pyreon/zero': 'workspace:*' }
    write('package.json', { dependencies: { '@pyreon/runtime-dom': '^0.54.0', ...dependencies } })
    const { code, text } = run()
    expect(code).toBe(0)
    expect(text).toContain('Every @pyreon/* version in this package.json is already on 0.54.0.')
    const line = 'not compared, because the range names no version: @pyreon/core (`catalog:`), @pyreon/form (`latest`), @pyreon/http (`file:../http`)'
    expect(text).toMatch(new RegExp(`${RegExp.escape(line)}$`, 'm'))
    expect(JSON.parse(run({ json: true }).text)).toMatchObject({ notCompared: ['@pyreon/core', '@pyreon/form', '@pyreon/http'] })
    // Also next to a range that is raised.
    write('package.json', { dependencies: { '@pyreon/runtime-dom': '^0.53.0', ...dependencies } })
    expect(run().text).toContain(line)
  })

  it('without --to, a root with only the old install below it still names the packages', () => {
    write('package.json', { name: 'root' })
    write('node_modules/@pyreon/runtime-dom/package.json', { name: '@pyreon/runtime-dom', version: '0.53.0' })
    write('web/package.json', deps('^0.53.0'))
    const lines: string[] = []
    for (const to of ['log', 'error'] as const) vi.spyOn(console, to).mockImplementation((text) => void lines.push(String(text)))
    expect(upgrade({ cwd: root })).toBe(1)
    expect(listed(lines.join('\n'))).toEqual(['web/package.json'])
  })
})
