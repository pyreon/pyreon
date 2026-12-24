/** Every `upgrade` command that `pyreon upgrade` and its guide print is run here word for word: it has to migrate the code. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newestChange } from '../codemods'
import { runPyreonCli } from '../index'
import { newestKnown, type UpgradeOptions, upgrade } from '../upgrade'
import { upgradeCommand } from '../upgrade-command'

const OLD = `import { useForm } from '@pyreon/form'\nexport const busy = () => useForm().isSubmitting()\n`
const NEW = OLD.replace('isSubmitting', 'pending')

let root: string
let printed: string[]

const write = (path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

const read = (path: string): string => readFileSync(join(root, path), 'utf8')

/** What an install of this version leaves in `node_modules`. */
function install(version: string): void {
  const name = version.startsWith('0.59') ? 'isSubmitting' : 'pending'
  write('node_modules/@pyreon/form/package.json', JSON.stringify({ name: '@pyreon/form', version, types: 'index.d.ts' }))
  write('node_modules/@pyreon/form/index.d.ts', `export interface FormState { ${name}: () => boolean }\nexport declare function useForm(): FormState\n`)
}

const declare = (range: string, path = 'package.json'): void => write(path, JSON.stringify({ dependencies: { '@pyreon/form': range } }))

/** Where a command without `--to` goes from the old versions. It moves with every release of this CLI. */
const NEWEST = newestKnown('0.59.0')

/** The state the guide leads to: the old versions declared and installed, the code still old. */
function goBack(): void {
  declare('^0.59.0')
  install('0.59.0')
}

/** Run `pyreon upgrade` and give the commands it printed. */
function commandsOf(options: Omit<UpgradeOptions, 'cwd'>): string[] {
  printed = []
  upgrade({ cwd: root, ...options })

  return commandsIn(printed.join('\n'))
}

const commandsIn = (text: string): string[] => text.match(/npx @pyreon\/cli@\S+ upgrade(?: --[a-z]+| \d[\w.-]*)*/g) ?? []

/** Run one as a shell would, in `folder`. A release candidate needs its own CLI: `latest` does not have it. */
async function runPrinted(command: string, folder = ''): Promise<void> {
  const [npx, cli, ...argv] = command.split(' ')
  const to = argv[argv.indexOf('--to') + 1]!
  expect([npx, cli]).toEqual(['npx', `@pyreon/cli@${to.includes('-') ? to : 'latest'}`])
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, folder))
  await runPyreonCli(argv)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-printed-'))
  printed = []
  write('a.ts', OLD)
  for (const to of ['log', 'error'] as const) vi.spyOn(console, to).mockImplementation((text) => void printed.push(String(text)))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('a printed upgrade command does what it says', () => {
  it.each([
    ['without --to', {}, `^${NEWEST}`],
    ['with --to', { to: '0.60.0', write: true }, '^0.60.0'],
    ['with --to and --exact, which only takes the caret away', { to: '0.60.0', exact: true, write: true }, '0.60.0'],
    ['with --exact in a dry run', { to: '0.60.0', exact: true }, '0.60.0'],
    ['with --json', { to: '0.60.0', exact: true, json: true }, '0.60.0'],
  ])('the versions were raised by hand: %s', async (_what, options, range) => {
    declare('^0.60.0')
    install('0.60.0')
    const commands = [...new Set(commandsOf(options))]
    expect(printed.join('\n')).toContain('No codemod ran')
    expect(commands).toHaveLength(1)
    expect(read('a.ts')).toBe(OLD)
    goBack()
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
    expect(read('package.json')).toContain(`"${range}"`)
  })

  it('the old versions are back, and the command has no --to: it names the newer version', async () => {
    goBack()
    const commands = commandsOf({ write: true })
    expect(read('a.ts')).toBe(OLD)
    expect(commands).toEqual([upgradeCommand({ target: NEWEST })])
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
  })

  it.each([
    ['', { to: '0.60.0' }, '^0.60.0'],
    [' with --exact', { to: '0.60.0', exact: true }, '0.60.0'],
  ])('a dry run%s keeps what was typed', async (_what, options, range) => {
    goBack()
    const commands = commandsOf(options)
    expect(commands).toHaveLength(1)
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
    expect(read('package.json')).toContain(`"${range}"`)
  })

  it('the new version is installed, but not declared', async () => {
    declare('^0.59.0')
    install('0.60.0')
    const commands = commandsOf({ to: '0.60.0', exact: true, write: true })
    expect(printed.join('\n')).toContain('a.ts:1: `@pyreon/form` is installed as 0.60.0')
    expect(commands).toHaveLength(1)
    goBack()
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
  })

  it.each([false, true])('the installed version has no such path any more (json: %s)', async (json) => {
    declare('^0.59.0')
    install('0.60.0')
    write('b.ts', `import { gone } from '@pyreon/form/gone'\nexport { gone }\n`)
    const commands = commandsOf({ to: '0.60.0', exact: true, write: true, json })
    expect(commands).toHaveLength(1)
    // On a line of its own: the message above it is wrapped.
    if (!json) expect(printed.join('\n')).toMatch(/^ {4}npx [^\n]*--write$/m)
    goBack()
    write('b.ts', 'export {}\n')
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
  })

  it('another package.json of the workspace, in its folder', async () => {
    goBack()
    declare('^0.59.0', 'packages/a/package.json')
    write('packages/a/a.ts', OLD)
    const commands = commandsOf({ to: '0.60.0', exact: true, write: true })
    expect(read('a.ts')).toBe(NEW)
    expect(read('packages/a/a.ts')).toBe(OLD)
    expect(commands).toHaveLength(1)
    await runPrinted(commands[0]!, 'packages/a')
    expect(read('packages/a/package.json')).toContain('"0.60.0"')
    expect(read('packages/a/a.ts')).toBe(NEW)
  })

  it('the upgrade guide, for versions that are raised already', async () => {
    const guide = readFileSync(join(import.meta.dirname, '../../../../../docs/src/content/docs/upgrading-to-v1.md'), 'utf8')
    const section = guide.split('### The versions are raised already\n')[1]!.split('\n## ')[0]!
    // The page fills in the released version (docs/vite-plugins/released-version.ts).
    expect(section).toContain(' --to {{@version}} ')
    const commands = commandsIn(section.replaceAll('{{@version}}', newestKnown('0.59.0')))
    expect(commands).toHaveLength(1)
    goBack()
    await runPrinted(commands[0]!)
    expect(read('a.ts')).toBe(NEW)
  })

  it.each([
    ['0.60.0-rc.0', '0.60.0', '0.60.0-rc.0'],
    ['1.0.0-rc.0', '1.0.0', '1.0.0-rc.0'],
    ['1.0.0-rc.1', '0.60.0', '1.0.0-rc.1'],
    ['0.60.0', '0.60.0', '0.60.0'],
    ['0.61.2', '0.60.0', '0.61.2'],
    // This repository before the release.
    ['0.59.1', '0.60.0', '0.60.0'],
  ])('CLI %s with a codemod of %s names %s, never a release that is not there yet', (cli, change, to) => {
    expect(newestKnown('0.59.0', cli, change)).toBe(to)
    // What the project has already is there, whatever the CLI is.
    expect(newestKnown('1.2.0', cli, change)).toBe('1.2.0')
  })

  it('the CLI that decides is the one that runs', () => {
    const { version } = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8')) as { version: string }
    expect(NEWEST).toBe(newestKnown('0.59.0', version, newestChange()))
  })

  it('--json has the command in a field of its own', () => {
    declare('^0.60.0')
    commandsOf({ to: '0.60.0', json: true })
    const { note, command } = JSON.parse(printed[0]!) as { note: string; command: string }
    expect(command).toBe(upgradeCommand({ target: '0.60.0' }))
    expect(note).toContain('No codemod ran')
    expect(note).not.toContain('npx')
  })

  it('an ordinary upgrade that crosses no codemod says nothing about them', () => {
    declare('^0.60.0')
    install('0.60.0')
    commandsOf({ to: '0.60.1', write: true })
    expect(printed.join('\n')).not.toContain('No codemod ran')
  })

  it('a release candidate is printed with its own CLI: `latest` does not have it', () => {
    expect(upgradeCommand({ target: '1.0.0-rc.0', exact: true })).toBe('npx @pyreon/cli@1.0.0-rc.0 upgrade --to 1.0.0-rc.0 --exact --write')
  })
})
