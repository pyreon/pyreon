// `pyreon add` installs the version the project is on. A bare name installs the newest one: npm then refuses it (ERESOLVE),
// and Bun installs a second copy of what it needs.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { add, parsePackage } from '../add'
import { nativeCompilerNotInstalled } from '../doctor/gates/native-audit'
import { projectVersion } from '../project-version'
import { upgrade } from '../upgrade'

let app: string
let logs: string[]

const write = (path: string, content: unknown): void => {
  mkdirSync(dirname(join(app, path)), { recursive: true })
  writeFileSync(join(app, path), typeof content === 'string' ? content : JSON.stringify(content))
}

const install = (name: string, version: string, folder = '.'): void =>
  write(join(folder, 'node_modules', name, 'package.json'), { name, version })

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'px-add-version-'))
  logs = []
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(app, { recursive: true, force: true })
})

const printed = (packages: string[], cwd = app): string => {
  expect(add({ packages, cwd, dryRun: true, json: false })).toBe(0)

  return logs.join('\n')
}

describe('pyreon add installs the version of the project', () => {
  it('the installed version of @pyreon/core, and says so', () => {
    install('@pyreon/core', '0.59.0')
    const text = printed(['query', '@pyreon/toast'])
    expect(text).toContain('$ npm install @pyreon/query@0.59.0 @pyreon/toast@0.59.0\n')
    expect(text).toContain('0.59.0 is the installed version of @pyreon/core')
    expect(text).toContain('pyreon upgrade')
  })

  it('hands that version to the package manager', () => {
    install('@pyreon/core', '0.59.0')
    write('bin/npm', '#!/bin/sh\nprintf "%s\\n" "$@" > "$PWD/arguments.txt"\n')
    chmodSync(join(app, 'bin/npm'), 0o755)
    vi.stubEnv('PATH', `${join(app, 'bin')}${delimiter}${process.env['PATH']}`)
    expect(add({ packages: ['query', 'form@0.60.1'], cwd: app, dryRun: false, json: false })).toBe(0)
    expect(readFileSync(join(app, 'arguments.txt'), 'utf8')).toBe('install\n@pyreon/query@0.59.0\n@pyreon/form@0.60.1\n')
  })

  it('names `pyreon upgrade` when the install fails, for a package that is newer than the project', () => {
    const said: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void said.push(a.map(String).join(' ')))
    install('@pyreon/core', '0.59.0')
    write('bin/npm', '#!/bin/sh\nexit 1\n')
    chmodSync(join(app, 'bin/npm'), 0o755)
    vi.stubEnv('PATH', `${join(app, 'bin')}${delimiter}${process.env['PATH']}`)
    expect(add({ packages: ['query'], cwd: app, dryRun: false, json: false })).toBe(1)
    const lines = said.join('\n').split('\n').map((line) => line.trim())
    // On a line of its own, so that nothing else is copied with it.
    expect(lines).toContain('npm install @pyreon/query@0.59.0')
    expect(lines).toContain('A package that is newer than 0.59.0 comes with `pyreon upgrade`')
  })

  it('a version you write yourself stays, and its recipe is still found', () => {
    install('@pyreon/core', '0.59.0')
    const text = printed(['query@0.60.1', '@pyreon/toast@next'])
    expect(text).toContain('$ npm install @pyreon/query@0.60.1 @pyreon/toast@next\n')
    expect(text).toContain('QueryClientProvider')
    expect(text).not.toContain('installed version of')
  })

  it('a project without a @pyreon package gets the newest', () => {
    write('package.json', { name: 'app', dependencies: { react: '^19.0.0' } })
    const text = printed(['query'])
    expect(text).toContain('$ npm install @pyreon/query\n')
    expect(text).not.toContain('pyreon upgrade')
  })

  it('--json has the same command, the version and where it is from', () => {
    install('@pyreon/core', '0.59.0')
    expect(add({ packages: ['atlas'], cwd: app, dryRun: true, json: true })).toBe(0)
    const plan = JSON.parse(logs.join('\n'))
    expect(plan.packages).toEqual(['@pyreon/atlas'])
    expect(plan.command).toBe('npm install @pyreon/atlas@0.59.0')
    expect(plan.version).toEqual({ version: '0.59.0', from: '@pyreon/core', installed: true })
    expect(plan.recipes[0].recipe.devDependencies.packages).toEqual(['vite', '@pyreon/vite-plugin@0.59.0', '@pyreon/zero@0.59.0'])
  })

  it('the dev dependencies of a recipe are on it too, and those of others are not', () => {
    install('@pyreon/core', '0.59.0')
    write('pnpm-lock.yaml', '')
    expect(printed(['atlas'])).toContain('pnpm add -D vite @pyreon/vite-plugin@0.59.0 @pyreon/zero@0.59.0\n')
  })

  it('doctor names it where it asks for a second package', async () => {
    install('@pyreon/core', '0.59.0')
    write('bun.lock', '')
    expect(await nativeCompilerNotInstalled(app)).toContain('`bun add -d @pyreon/native-compiler@0.59.0`')
  })
})

const refused = (packages: string[], cwd = app): string => {
  const said: string[] = []
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void said.push(a.map(String).join(' ')))
  expect(add({ packages, cwd, dryRun: true, json: false })).toBe(1)

  return said.join('\n')
}

// npm stops with ERESOLVE in this state, and Bun puts a package in the old version beside the others in the new one.
describe('package.json and what is installed do not say the same', () => {
  it('after `pyreon upgrade --write`: it names the step that is left', () => {
    install('@pyreon/core', '0.59.1')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' } })
    const text = refused(['query'])
    expect(text).toContain('package.json asks for @pyreon/core ^0.60.0, and 0.59.1 is installed')
    expect(text).toContain('run `npm update` first')
    expect(printed(['query@0.59.1'])).toContain('@pyreon/query@0.59.1')
  })

  it.each([
    ['a newer one is installed', { '@pyreon/core': '^0.59.1' }, '@pyreon/core ^0.59.1, and 0.60.0 is installed'],
    ['the range has only an upper end', { '@pyreon/core': '<0.60' }, '@pyreon/core <0.60, and 0.60.0 is installed'],
    ['only another package has another one', { '@pyreon/core': '*', '@pyreon/zero': '^0.61.0' }, '@pyreon/zero ^0.61.0, and 0.60.0 is installed'],
    ['a candidate', { '@pyreon/core': '0.60.0-rc.10' }, '@pyreon/core 0.60.0-rc.10, and 0.60.0 is installed'],
  ])('%s', (_, dependencies, why) => {
    for (const name of Object.keys(dependencies)) install(name, '0.60.0')
    write('package.json', { dependencies })
    expect(refused(['query'])).toContain(why)
  })

  // `npm update` raises other packages too, and here nothing has to be raised.
  it.each([
    ['newer than the range', { '@pyreon/core': '^0.59.1' }, 'npm install'],
    ['above its upper end', { '@pyreon/core': '<0.60' }, 'npm install'],
    ['older than the range', { '@pyreon/core': '^0.61.0' }, 'npm update'],
  ])('npm, the installed one is %s', (_, dependencies, command) => {
    for (const name of Object.keys(dependencies)) install(name, '0.60.0')
    write('package.json', { dependencies })
    expect(refused(['query'])).toContain(`run \`${command}\` first`)
  })

  it('npm, one is newer and one older than a range they share: the older one decides', () => {
    install('@pyreon/core', '0.61.0')
    install('@pyreon/zero', '0.59.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0', '@pyreon/zero': '^0.60.0' } })
    expect(refused(['query'])).toContain('run `npm update` first')
  })

  // `npm update` stops with ERESOLVE here, and Bun leaves the core in the old version.
  it.each([
    ['^0.59.1', '^0.61.0', '@pyreon/core ^0.59.1 and for @pyreon/zero ^0.61.0'],
    ['^0.61.0', '^0.59.1', '@pyreon/zero ^0.59.1 and for @pyreon/core ^0.61.0'],
    ['<0.60', '^0.60.0', '@pyreon/core <0.60 and for @pyreon/zero ^0.60.0'],
    ['^0.60.0', '0.60.0-rc.10', '@pyreon/zero 0.60.0-rc.10 and for @pyreon/core ^0.60.0'],
  ])('two ranges that exclude each other, %s and %s: `pyreon upgrade --write` comes first', (core, zero, both) => {
    install('@pyreon/core', '0.60.0')
    install('@pyreon/zero', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': core, '@pyreon/zero': zero } })
    const text = refused(['query']).replaceAll(/\s+/g, ' ')
    expect(text).toContain(`package.json asks for ${both}, and no one version is in both`)
    expect(text).toContain('run `pyreon upgrade --write`, then `npm update`, then this command again')
  })

  it('also when the package with the other range is not installed yet', () => {
    install('@pyreon/core', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0', '@pyreon/zero': '^0.61.0' } })
    expect(refused(['query'])).toContain('pyreon upgrade --write')
  })

  it('after that command the install is what is left', () => {
    install('@pyreon/core', '0.60.0')
    install('@pyreon/zero', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.59.1', '@pyreon/zero': '^0.61.0' } })
    upgrade({ cwd: app, write: true })
    expect(JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).dependencies).toEqual({ '@pyreon/core': '^0.61.0', '@pyreon/zero': '^0.61.0' })
    expect(refused(['query'])).toContain('run `npm update` first')
  })

  it('it names the way out for a version that `overrides` holds', () => {
    install('@pyreon/core', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.59.1' }, overrides: { '@pyreon/core': '0.60.0' } })
    const lines = refused(['query', 'form@~0.59.1', 'toast@^0.59.0']).split('\n').map((line) => line.trim())
    expect(lines).toContain('pyreon add @pyreon/query@0.60.0 @pyreon/form@~0.59.1 "@pyreon/toast@^0.59.0"')
    expect(printed(['query@0.60.0'])).toContain('$ npm install @pyreon/query@0.60.0\n')
  })

  it('one of them is not installed', () => {
    install('@pyreon/core', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0', '@pyreon/zero': '^0.60.0' } })
    const text = refused(['query'])
    expect(text).toContain('package.json asks for @pyreon/zero ^0.60.0, and it is not installed')
    expect(text).toContain('run `npm install` first')
  })

  it.each(['workspace:^', 'catalog:', 'latest', '*', '^0.60.0-rc.1', '>=0.59'])('%s does not stop it', (range) => {
    install('@pyreon/core', '0.60.0')
    install('@pyreon/zero', '0.60.0')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0', '@pyreon/zero': range } })
    expect(printed(['query'])).toContain('$ npm install @pyreon/query@0.60.0\n')
  })
})

describe('a lockfile and nothing installed', () => {
  it.each([
    ['bun.lock', 'bun install'],
    ['pnpm-lock.yaml', 'pnpm install'],
    ['yarn.lock', 'yarn install'],
    ['package-lock.json', 'npm install'],
  ])('%s: it asks for `%s`', (lockfile, command) => {
    write(lockfile, '')
    write('package.json', { dependencies: { '@pyreon/core': '^0.59.0' } })
    expect(refused(['query'])).toContain(`run \`${command}\` first`)
    expect(printed(['query@0.59.1'])).toContain('@pyreon/query@0.59.1')
  })

  it('also in a package of a workspace', () => {
    write('bun.lock', '')
    write('apps/web/package.json', { dependencies: { '@pyreon/core': '^0.59.0' } })
    expect(refused(['query'], join(app, 'apps/web'))).toContain('run `bun install` first')
  })

  it.each(['workspace:^', 'catalog:'])('%s does not stop it', (range) => {
    write('bun.lock', '')
    write('package.json', { dependencies: { '@pyreon/core': range } })
    expect(printed(['query'])).toContain('$ bun add @pyreon/query\n')
  })

  it('Yarn without node_modules goes on with the range: an install would not change that', () => {
    write('yarn.lock', '')
    write('.pnp.cjs', '')
    write('package.json', { dependencies: { '@pyreon/core': '^0.59.0' } })
    expect(printed(['query'])).toContain('$ yarn add "@pyreon/query@^0.59.0"\n')
  })
})

// After a `git pull`: the range still takes both versions, and the package manager would raise the others to the one in the lockfile.
describe('the lockfile has another version than the installed one', () => {
  const NPM_LOCK = { packages: { 'node_modules/@pyreon/core': { version: '0.60.2' }, 'node_modules/@pyreon/core-extra': { version: '0.60.1' } } }
  const BERRY = '"@pyreon/core@npm:^0.60.0":\n  version: 0.60.2\n  resolution: "@pyreon/core@npm:0.60.2"\n'
  const lockfiles: [string, string, string, unknown][] = [
    ['npm', 'package-lock.json', 'npm install', NPM_LOCK],
    ['Bun', 'bun.lock', 'bun install', '{ "packages": {\n    "@pyreon/core": ["@pyreon/core@0.60.2", "", {}, "sha512-x"],\n} }'],
    ['pnpm', 'pnpm-lock.yaml', 'pnpm install', "packages:\n\n  '@pyreon/core@0.60.2':\n    resolution: {}\n\nsnapshots:\n\n  '@pyreon/core@0.60.2(typescript@6.0.3)': {}\n"],
    ['Yarn 1', 'yarn.lock', 'yarn install', '"@pyreon/core@0.60.x", "@pyreon/core@^0.60.0":\n  version "0.60.2"\n  resolved "x"\n'],
    ['Yarn 4', 'yarn.lock', 'yarn install', BERRY],
  ]

  it.each(lockfiles)('%s: it asks for the install', (_, file, command, content) => {
    write(file, content)
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' } })
    install('@pyreon/core', '0.60.1')
    const text = refused(['query'])
    expect(text).toContain('the lockfile has @pyreon/core 0.60.2, and 0.60.1 is installed')
    expect(text).toContain(`run \`${command}\` first`)
    expect(refused(['query'], join(app, 'src'))).toContain(command)
    expect(printed(['query@0.60.1'])).toContain('@pyreon/query@0.60.1')
  })

  it.each(lockfiles)('%s: goes on when they are the same', (_, file, __, content) => {
    write(file, content)
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' } })
    install('@pyreon/core', '0.60.2')
    expect(printed(['query'])).toContain('@pyreon/query@0.60.2')
  })

  it.each([
    ['two versions, for two packages of a workspace', '"@pyreon/core": ["@pyreon/core@0.60.1"], "web/@pyreon/core": ["@pyreon/core@0.60.2"]'],
    ['a package of the workspace', '"@pyreon/core": ["@pyreon/core@workspace:packages/core"]'],
    ['nothing about it', '{}'],
  ])('%s: goes on', (_, content) => {
    write('bun.lock', content)
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' } })
    install('@pyreon/core', '0.60.1')
    expect(printed(['query'])).toContain('@pyreon/query@0.60.1')
  })

  it.each([
    ['Yarn 1', '"@pyreon/core@^0.60.0", "@pyreon/core@link:../core":\n  version "0.0.0"\n  uid ""\n'],
    ['Yarn 4', '"@pyreon/core@link:../core::locator=app%40workspace%3A.":\n  version: 0.0.0-use.local\n'],
  ])('%s, `resolutions` puts a folder in the place of the version: goes on', (_, content) => {
    write('yarn.lock', content)
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' }, resolutions: { '@pyreon/core': 'link:../core' } })
    install('@pyreon/core', '0.60.1')
    expect(printed(['query'])).toContain('@pyreon/query@0.60.1')
  })

  // No install brings these together: the folder is what the project asks for.
  it.each<[string, string, string, unknown]>([
    ['npm', 'file:../core', 'package-lock.json', { packages: { 'node_modules/@pyreon/core': { resolved: '../core', link: true }, 'node_modules/x/node_modules/@pyreon/core': { version: '0.59.1' } } }],
    ['Bun', 'link:../core', 'bun.lock', '"@pyreon/core": ["@pyreon/core@link:../core", {}], "x/@pyreon/core": ["@pyreon/core@0.59.1", "", {}, "sha512-x"]'],
    ['pnpm', 'link:../core', 'pnpm-lock.yaml', "  '@pyreon/core@0.59.1':\n    resolution: {}\n"],
    ['pnpm, workspace:', 'workspace:^', 'pnpm-lock.yaml', "  '@pyreon/core@0.59.1':\n    resolution: {}\n"],
    ['Yarn 1', 'link:../core', 'yarn.lock', '"@pyreon/core@0.59.1":\n  version "0.59.1"\n\n"@pyreon/core@link:../core":\n  version "0.0.0"\n'],
    ['Yarn 4', 'portal:../core', 'yarn.lock', '"@pyreon/core@npm:0.59.1":\n  version: 0.59.1\n\n"@pyreon/core@portal:../core::locator=app%40workspace%3A.":\n  version: 0.0.0-use.local\n'],
  ])('%s, a linked folder and a version that another package brings: goes on', (_, range, file, content) => {
    write(file, content)
    write('package.json', { dependencies: { '@pyreon/core': range } })
    install('@pyreon/core', '0.60.1')
    expect(printed(['query'])).toContain('@pyreon/query@0.60.1')
  })

  it('one with conflict marks says nothing', () => {
    write('package-lock.json', '{ <<<<<<< HEAD')
    write('package.json', { dependencies: { '@pyreon/core': '^0.60.0' } })
    install('@pyreon/core', '0.60.1')
    expect(printed(['query'])).toContain('@pyreon/query@0.60.1')
  })

  it.each([
    ['npm:^0.60.0', '"@pyreon/core@npm:^0.60.0":\n  version: 0.60.2\n'],
    ['npm:@pyreon/core@^0.60.0', '"@pyreon/core@npm:@pyreon/core@^0.60.0":\n  version "0.60.2"\n'],
  ])('%s is a range too', (range, content) => {
    write('yarn.lock', content)
    write('package.json', { dependencies: { '@pyreon/core': range } })
    install('@pyreon/core', '0.60.1')
    expect(refused(['query'])).toContain('the lockfile has @pyreon/core 0.60.2, and 0.60.1 is installed')
  })

  it.each(['npm:@acme/fork@^1', 'npm:fork@1.0.0', 'npm:@pyreon/core-fork@^1'])('%s is another package under its name: goes on', (range) => {
    write('yarn.lock', `"@pyreon/core@${range}":\n  version "1.0.0"\n\n"@pyreon/core@^0.60.0":\n  version "0.60.2"\n`)
    write('package.json', { dependencies: { '@pyreon/core': range } })
    install('@pyreon/core', '1.0.1')
    expect(printed(['query'])).toContain('$ yarn add ')
  })

  it('a version from the catalog counts too', () => {
    write('pnpm-lock.yaml', "  '@pyreon/zero@0.60.2':\n")
    write('package.json', { dependencies: { '@pyreon/zero': 'catalog:' } })
    install('@pyreon/zero', '0.60.1')
    expect(refused(['query'])).toContain('the lockfile has @pyreon/zero 0.60.2, and 0.60.1 is installed')
  })
})

describe('the command can be pasted', () => {
  it.each(['../x', '@pyreon/../x', 'a b', '', 'Query', '.hidden', 'x;y', 'a/b', 'x'.repeat(210)])('%j is not the name of a package', (name) => {
    expect(refused([name])).toContain('is not the name of a package')
    expect(logs).toEqual([])
  })

  it.each(['$(id)', '`id`', 'a"b', "a'b", 'a\\b', '1.0.0\n2', '%PATH%', '!x'])('%j is not a version', (version) => {
    expect(refused([`query@${version}`])).toContain('is not a version')
    expect(logs).toEqual([])
  })

  it.each([
    ['0.60.1', '@pyreon/query@0.60.1'],
    ['1.0.0-rc.1+build.7', '@pyreon/query@1.0.0-rc.1+build.7'],
    ['~0.60.1', '@pyreon/query@~0.60.1'],
    ['^0.60.1', '"@pyreon/query@^0.60.1"'],
    ['>=0.58 <0.61', '"@pyreon/query@>=0.58 <0.61"'],
    ['*', '"@pyreon/query@*"'],
    ['npm:@pyreon/query@0.60.1', '"@pyreon/query@npm:@pyreon/query@0.60.1"'],
  ])('%s is printed as %s, and the same in --json', (version, printedAs) => {
    expect(printed([`query@${version}`])).toContain(`$ npm install ${printedAs}\n`)
    logs = []
    expect(add({ packages: [`query@${version}`], cwd: app, dryRun: true, json: true })).toBe(0)
    expect(JSON.parse(logs.join('\n')).command).toBe(`npm install ${printedAs}`)
  })
})

describe('where the version is read', () => {
  it.each(['0.59.0"; id; "', '$(id)', '0.59', '\u001B[2J'])('not from an installed package whose version is %j', (version) => {
    install('@pyreon/core', version)
    install('@pyreon/zero', version)
    expect(projectVersion(app)).toBeUndefined()
    install('@pyreon/zero', '0.59.0')
    expect(projectVersion(app)?.version).toBe('0.59.0')
  })

  it('in a folder above, for a package of a workspace', () => {
    install('@pyreon/core', '0.59.0')
    mkdirSync(join(app, 'apps/web'), { recursive: true })
    expect(printed(['query'], join(app, 'apps/web'))).toContain('@pyreon/query@0.59.0')
  })

  it('the nearest one wins', () => {
    install('@pyreon/core', '0.58.0')
    install('@pyreon/core', '0.59.0', 'apps/web')
    expect(projectVersion(join(app, 'apps/web'))?.version).toBe('0.59.0')
  })

  it('from another package, where pnpm does not link the core', () => {
    install('@pyreon/zero', '0.59.0')
    expect(projectVersion(app)).toEqual({ version: '0.59.0', from: '@pyreon/zero', installed: true })
  })

  // pnpm: the member has its own zero, and the core beside it is the one of the root.
  it.each(['apps/web', 'apps/web/src'])('from what the package itself declares, before a core further up (%s)', (folder) => {
    install('@pyreon/core', '0.59.0')
    install('@pyreon/zero', '0.60.0', 'apps/web')
    write('apps/web/package.json', { dependencies: { '@pyreon/zero': '^0.60.0' } })
    expect(projectVersion(join(app, folder))).toEqual({ version: '0.60.0', from: '@pyreon/zero', installed: true })
  })

  it('the version most of them are on, and the one of the core between two', () => {
    install('@pyreon/core', '0.60.0')
    install('@pyreon/zero', '0.60.0')
    install('@pyreon/lint', '0.58.0', 'apps/web')
    write('apps/web/package.json', { dependencies: { '@pyreon/lint': '^0.58.0', '@pyreon/zero': '^0.60.0' } })
    const web = join(app, 'apps/web')
    expect(projectVersion(web)).toEqual({ version: '0.60.0', from: '@pyreon/core', installed: true })
    install('@pyreon/cli', '0.58.0', 'apps/web')
    write('apps/web/package.json', { dependencies: { '@pyreon/cli': '^0.58.0', '@pyreon/lint': '^0.58.0', '@pyreon/zero': '^0.60.0' } })
    expect(projectVersion(web)?.version).toBe('0.58.0')
  })

  it('from its own core, whatever the others are on', () => {
    install('@pyreon/core', '0.60.0')
    install('@pyreon/zero', '0.59.0')
    install('@pyreon/lint', '0.59.0')
    write('package.json', { dependencies: { '@pyreon/lint': '*', '@pyreon/zero': '*', '@pyreon/core': '*' } })
    expect(projectVersion(app)).toEqual({ version: '0.60.0', from: '@pyreon/core', installed: true })
  })

  it('from the range in package.json before the first install', () => {
    write('package.json', { devDependencies: { '@pyreon/cli': '^0.58.0' }, dependencies: { '@pyreon/zero': '^0.59.0', '@pyreon/core': '>=0.59.0 <0.60.0' } })
    const text = printed(['query'])
    expect(text).toContain('$ npm install "@pyreon/query@>=0.59.0 <0.60.0"\n')
    expect(text).toContain('the range of @pyreon/core in package.json')
  })

  it.each(['workspace:^', 'catalog:', 'file:../core'])('not from %s, which names no version', (range) => {
    write('package.json', { dependencies: { '@pyreon/core': range } })
    expect(projectVersion(app)).toBeUndefined()
  })

  it('a package.json that does not parse gives none', () => {
    write('package.json', '{ <<<<<<< HEAD')
    expect(projectVersion(app)).toBeUndefined()
  })
})

describe('parsePackage', () => {
  it.each([
    ['query', '@pyreon/query', undefined],
    ['query@0.60.1', '@pyreon/query', '0.60.1'],
    ['@pyreon/query', '@pyreon/query', undefined],
    ['@pyreon/query@next', '@pyreon/query', 'next'],
    ['query@', '@pyreon/query', undefined],
  ])('%s', (input, name, version) => {
    expect(parsePackage(input)).toEqual({ name, version })
  })
})
