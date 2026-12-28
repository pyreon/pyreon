/**
 * Which files `pyreon upgrade`, `check` and `plain` read (#5368): all of the
 * project's own code, no build output, and nothing behind a symbolic link.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { stripAnsi } from '@pyreon/ansi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { check } from '../check'
import { plain } from '../plain'
import { changedFiles, listPaths, listProject, projectFiles } from '../project-files'
import { upgrade } from '../upgrade'

const REACT = "import { useState } from 'react'\nexport const a = useState(1)\n"
const OLD_RENDER = "import { render } from '@pyreon/runtime-dom'\nrender(null, document.body)\n"
const PACKAGE = '{ "name": "app" }'
let root: string
let printed: string

const write = (file: string, body = ''): void => {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
}

const read = (file: string): string => readFileSync(join(root, file), 'utf8')

const git = (...args: string[]): void => {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root, stdio: 'ignore' })
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-project-files-')))
  printed = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
    printed += String(text)

    return true
  })
  vi.spyOn(console, 'log').mockImplementation((...args) => void (printed += `${args.join(' ')}\n`))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('projectFiles', () => {
  it('takes the files git tracks or would add, and names the code it leaves out', () => {
    git('init', '-q')
    write('.gitignore', '/server/generated\n*.gen.ts\n')
    write('app/package.json', PACKAGE)
    const own = ['app/src/coverage/plan.ts', 'app/src/dist/a.ts', 'app/src/lib/db.ts', 'server/src/index.ts']
    const names = ['.next', '.output', 'build', 'coverage', 'dist', 'dist-ssr', 'lib', 'out']
    const byName = [...names, 'node_modules'].map((name) => `app/${name}/index.js`)
    const ignored = ['app/src/api.gen.ts', 'server/generated/index.js']
    for (const file of [...own, ...byName, ...ignored]) write(file)
    const files = ['.gitignore', 'app/package.json', ...own].sort()

    // Nothing is tracked, and no pattern in `.gitignore` names the build folders.
    const folders = names.map((name) => `app/${name}/`).sort()
    expect(listProject(root)).toEqual({ files, skipped: folders })

    git('add', '--force', '.')
    expect(listProject(root)).toEqual({ files, skipped: [...folders, ...ignored].sort() })
    expect(listProject(root, { only: (path) => path.endsWith('.gen.ts') })).toEqual({
      files: [],
      skipped: ['app/src/api.gen.ts'],
    })
  })

  it('goes by folder names outside a repository, and in a folder git ignores', () => {
    const files = ['package.json', 'server/src/index.ts', 'src/coverage/plan.ts', 'src/lib/db.ts']
    const generated = ['.next/a.js', 'build/a.js', 'coverage/a.js', 'dist-ssr/a.js', 'dist/a.js', 'lib/a.js', 'out/a.js']
    for (const file of [...files, ...generated, 'server/lib/index.js', 'node_modules/a/index.js']) write(`app/${file}`)
    const skipped = ['.next/', 'build/', 'coverage/', 'dist-ssr/', 'dist/', 'lib/', 'out/', 'server/lib/']
    expect(listProject(join(root, 'app'))).toEqual({ files, skipped })
    expect(listProject(join(root, 'app'), { only: (path) => path.endsWith('.ts') }).skipped).toEqual([])

    git('init', '-q')
    write('.gitignore', 'app\n')
    expect(listProject(join(root, 'app'))).toEqual({ files, skipped })
    git('add', '--force', 'app/src/lib/db.ts')
    expect(listProject(join(root, 'app'))).toEqual({ files, skipped })
  })

  it('reads src/lib/ and src/out/ beside a package.json that only sets how Node loads src/', () => {
    const files = ['package.json', 'src/lib/db.ts', 'src/out/print.ts', 'src/package.json']
    for (const file of [...files, 'lib/a.js', 'out/a.js']) write(file, PACKAGE)
    write('src/package.json', '{ "type": "module" }')
    expect(listProject(root)).toEqual({ files, skipped: ['lib/', 'out/'] })
  })

  it('does not read a tracked folder that is now a link', () => {
    git('init', '-q')
    for (const file of ['app/src/lib/db.ts', 'app/src/a.ts', 'app/src/a.gen.ts', 'outside/db.ts']) write(file)
    write('.gitignore', '*.gen.ts\n')
    git('add', '.')
    rmSync(join(root, 'app/src/lib'), { recursive: true })
    symlinkSync(join(root, 'outside'), join(root, 'app/src/lib'))

    expect(projectFiles(join(root, 'app'))).toEqual(['src/a.ts'])
    // A link on the way to the project itself is fine.
    symlinkSync(join(root, 'app'), join(root, 'linked'))
    expect(projectFiles(join(root, 'linked'))).toEqual(['src/a.ts'])
  })

  it.each(['outside a repository', 'in a repository'])('follows no symbolic link %s', (where) => {
    write('outside/secret.ts')
    write('app/src/a.ts')
    symlinkSync(join(root, 'outside'), join(root, 'app/src/folder'))
    symlinkSync(join(root, 'outside/secret.ts'), join(root, 'app/src/file.ts'))
    symlinkSync(join(root, 'missing.ts'), join(root, 'app/src/broken.ts'))
    symlinkSync(join(root, 'app'), join(root, 'app/src/circle'))
    if (where === 'in a repository') git('init', '-q')

    expect(projectFiles(join(root, 'app'))).toEqual(['src/a.ts'])
  })
})

describe('changedFiles', () => {
  it('goes by git alone, not by folder names', () => {
    const own = ['.vitepress/config.ts', 'build/a.ts', 'lib/a.ts', 'out/a.ts', 'src/a.ts']
    git('init', '-q')
    write('package.json', PACKAGE)
    write('.gitignore', '/dist\n*.gen.ts\n')
    write('src/same.ts')
    for (const file of [...own, 'src/gone.ts', 'src/api.gen.ts']) write(file)
    git('add', '--force', '.')
    // Without a commit yet, everything that is added is new.
    expect(changedFiles(root)).toEqual(['.gitignore', 'package.json', ...own, 'src/gone.ts', 'src/same.ts'].sort())

    git('commit', '-qm', 'first')
    expect(changedFiles(root)).toEqual([])
    for (const file of [...own, 'src/api.gen.ts', 'dist/a.ts', 'lib/new.ts']) write(file, 'changed')
    rmSync(join(root, 'src/gone.ts'))
    write('outside.ts')
    symlinkSync(join(root, 'outside.ts'), join(root, 'src/link.ts'))
    expect(changedFiles(root)).toEqual([...own, 'lib/new.ts', 'outside.ts'].sort())
    expect(changedFiles(join(root, 'lib'))).toEqual(['a.ts', 'new.ts'])
  })
})

describe('the commands that use it', () => {
  it('upgrade migrates src/lib/, and neither build output nor a linked file', () => {
    write('app/package.json', JSON.stringify({ dependencies: { '@pyreon/runtime-dom': '^0.53.0' } }))
    for (const file of ['app/src/lib/boot.ts', 'app/build/boot.js', 'outside/boot.ts']) write(file, OLD_RENDER)
    symlinkSync(join(root, 'outside'), join(root, 'app/src/shared'))
    upgrade({ cwd: join(root, 'app'), to: '0.59.0', write: true })

    expect(read('app/src/lib/boot.ts')).toContain('mount(')
    expect(read('app/build/boot.js')).toBe(OLD_RENDER)
    expect(read('outside/boot.ts')).toBe(OLD_RENDER)
  })

  it('upgrade names the code it did not read, also when git does not track it', () => {
    write('package.json', JSON.stringify({ dependencies: { '@pyreon/runtime-dom': '^0.53.0' } }))
    write('src/boot.ts', OLD_RENDER)
    write('lib/boot.ts', OLD_RENDER)
    write('dist/style.css')
    for (const where of ['outside a repository', 'in a new repository']) {
      if (where === 'in a new repository') git('init', '-q')
      printed = ''
      upgrade({ cwd: root, to: '0.59.0', json: true })
      expect(JSON.parse(printed), where).toMatchObject({ skipped: ['lib/'] })
    }
  })

  it('upgrade names the tracked code it did not read', () => {
    git('init', '-q')
    write('package.json', JSON.stringify({ dependencies: { '@pyreon/runtime-dom': '^0.53.0' } }))
    write('.gitignore', '*.gen.ts\n')
    for (const file of ['lib/boot.ts', 'src/boot.ts', 'src/api.gen.ts']) write(file, OLD_RENDER)
    write('.github/workflows/ci.yml')
    git('add', '--force', '.')
    upgrade({ cwd: root, to: '0.59.0', json: true })
    expect(JSON.parse(printed)).toMatchObject({ skipped: ['lib/', 'src/api.gen.ts'] })
    printed = ''
    upgrade({ cwd: root, to: '0.59.0', write: true })

    expect(printed).toContain('The codemods did not read lib/, src/api.gen.ts.')
    expect(printed).toContain('migrate it by hand')
    expect(read('src/boot.ts')).toContain('mount(')
    for (const file of ['lib/boot.ts', 'src/api.gen.ts']) expect(read(file)).toBe(OLD_RENDER)
  })

  it('check reads src/lib/', async () => {
    write('src/lib/a.ts', REACT)
    expect(await check({ paths: ['src'], cwd: root, json: true, fix: false })).toBe(1)
    expect(printed).toContain('src/lib/a.ts')
  })

  it('check without paths finds a changed file from a subfolder of the repository', async () => {
    git('init', '-q')
    write('apps/web/src/a.ts', 'export const a = 1\n')
    git('add', '.')
    git('commit', '-qm', 'first')
    write('apps/web/src/a.ts', REACT)

    expect(await check({ paths: [], cwd: join(root, 'apps/web'), json: true, fix: false })).toBe(1)

    // Nothing behind a link.
    write('apps/web/src/a.ts', 'export const a = 1\n')
    write('outside/b.ts', REACT)
    symlinkSync(join(root, 'outside'), join(root, 'apps/web/src/shared'))
    expect(await check({ paths: [], cwd: join(root, 'apps/web'), json: true, fix: false })).toBe(0)
  })

  it.each(['lib/a.tsx', 'build/a.tsx', 'out/a.tsx', '.vitepress/a.tsx'])(
    'check finds a changed %s without paths, and names its folder when it scans the project',
    async (file) => {
      git('init', '-q')
      write('package.json', PACKAGE)
      write('src/fine.ts', 'export const fine = 1\n')
      write(file, 'export const a = 1\n')
      git('add', '--force', '.')
      git('commit', '-qm', 'first')
      write(file, REACT)
      expect(await check({ paths: [], cwd: root, json: true, fix: false })).toBe(1)
      expect(printed).toContain(file)

      const folder = `${dirname(file)}/`
      const run = async (options: { paths: string[]; json?: boolean; gha?: boolean }): Promise<string> => {
        printed = ''
        await check({ cwd: root, json: false, fix: false, ...options })

        return printed.replace(/\s+/g, ' ')
      }
      expect(JSON.parse(await run({ paths: ['.'], json: true }))).toMatchObject({ fileCount: 1, skipped: [folder] })
      expect(await run({ paths: ['.'] })).toContain(`Skipped ${folder}.`)
      expect(await run({ paths: ['.'], gha: true })).toContain(`::notice title=pyreon check::Skipped ${folder}.`)
      expect(JSON.parse(await run({ paths: ['.', folder], json: true }))).toMatchObject({ fileCount: 2, skipped: [] })
      expect(await run({ paths: [folder] })).not.toContain('Skipped')

      printed = ''
      await plain({ paths: [], cwd: root, json: false, write: false })
      expect(printed).toContain(`Skipped ${folder}.`)
    },
  )

  it('check names the skipped folders also when nothing else is there to check', async () => {
    write('package.json', PACKAGE)
    write('lib/a.tsx', REACT)
    write('library/style.css')
    expect(await check({ paths: ['.'], cwd: root, json: false, fix: false })).toBe(0)
    expect(printed).toContain('No source files matched')
    expect(printed).toContain('Skipped lib/.')
    printed = ''
    await check({ paths: ['.'], cwd: root, json: true, fix: false })
    expect(JSON.parse(printed)).toMatchObject({ fileCount: 0, skipped: ['lib/'] })
  })

  it('plain names the skipped folders, also when nothing else is there to scan', async () => {
    const run = async (...paths: string[]): Promise<{ matched?: number; skipped: string[]; summary?: { scanned: number } }> => {
      printed = ''
      await plain({ paths, cwd: root, json: true, write: false })

      return JSON.parse(printed)
    }
    write('package.json', PACKAGE)
    write('lib/a.tsx', REACT)
    write('lib/b.tsx', REACT)
    expect(await run()).toMatchObject({ matched: 0, skipped: ['lib/'] })
    printed = ''
    await plain({ paths: [], cwd: root, json: false, write: false })
    expect(printed).toContain('No source files matched')
    expect(printed).toContain('Skipped lib/.')

    write('.vitepress/theme.ts', REACT)
    write('src/a.tsx', REACT)
    expect(await run()).toMatchObject({ summary: { scanned: 1 }, skipped: ['.vitepress/', 'lib/'] })
    expect(await run('.', 'lib', '.vitepress')).toMatchObject({ summary: { scanned: 4 }, skipped: [] })
  })

  it.each([
    ['check', 1, (paths: string[], json: boolean) => check({ paths, cwd: root, json, fix: false })],
    ['plain', 0, (paths: string[], json: boolean) => plain({ paths, cwd: root, json, write: false })],
  ])('%s names a path that does not exist on stderr, does the others, and ends with %i', async (command, code, run) => {
    write('src/a.ts', 'export const a = 1\n')
    for (const json of [false, true]) {
      const errors: string[] = []
      const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((text) => errors.push(stripAnsi(String(text))) > 0)
      printed = ''
      expect(await run(['src', 'typo/'], json)).toBe(code)
      stderr.mockRestore()
      expect(errors).toHaveLength(1)
      expect(errors[0]).toContain(`pyreon ${command}`)
      expect(errors[0]).toContain('path not found: typo/')
      expect(printed).not.toContain('typo')
      if (json) expect(() => JSON.parse(printed)).not.toThrow()
      else expect(printed).toContain('1 file')
    }
  })

  it('a folder counts as skipped until every file in it is there', () => {
    for (const file of ['package.json', 'lib/a.tsx', 'lib/b.tsx', 'lib/style.css', 'src/a.tsx']) write(file)
    const list = (...paths: string[]): unknown => {
      const { files, ...rest } = listPaths(root, paths, (path) => path.endsWith('.tsx'))

      return { files: files.map((file) => relative(root, file)).sort(), ...rest }
    }
    expect(list('.', 'lib/a.tsx')).toEqual({ files: ['lib/a.tsx', 'src/a.tsx'], skipped: ['lib/'], missing: [] })
    expect(list('.', 'lib/a.tsx', 'lib/b.tsx')).toEqual({ files: ['lib/a.tsx', 'lib/b.tsx', 'src/a.tsx'], skipped: [], missing: [] })
    expect(list('lib', 'src/a.tsx', 'package.json', 'gone')).toEqual({
      files: ['lib/a.tsx', 'lib/b.tsx', 'src/a.tsx'],
      skipped: [],
      missing: ['gone'],
    })
  })

  it('plain takes a test file only when it is named or asked for', async () => {
    write('src/a.tsx', REACT)
    write('src/a.test.tsx', REACT)
    write('src/b.test.tsx', REACT)
    const scan = async (paths: string[], includeTests = false): Promise<unknown> => {
      printed = ''
      await plain({ paths, cwd: root, json: true, write: false, includeTests })
      const { scanned, skippedTests } = JSON.parse(printed).summary

      return { scanned, skippedTests }
    }
    expect(await scan(['src'])).toEqual({ scanned: 1, skippedTests: 2 })
    expect(await scan(['src', 'src/a.test.tsx'])).toEqual({ scanned: 2, skippedTests: 1 })
    expect(await scan(['src'], true)).toEqual({ scanned: 3, skippedTests: 0 })
  })

  it('plain reads src/lib/, also when the project is in a folder named build or tests', async () => {
    write('build/tests/app/src/lib/a.tsx', "import { signal } from '@pyreon/reactivity'\nexport const a = signal(1)\n")
    await plain({ paths: [], cwd: join(root, 'build/tests/app'), json: true, write: false })
    expect(printed).toContain('src/lib/a.tsx')
  })
})
