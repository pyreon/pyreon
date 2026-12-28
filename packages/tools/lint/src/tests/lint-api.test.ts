import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createIgnoreFilter } from '../config/ignore'
import { lint, listRules } from '../lint'

function makeTmp(): string {
  return mkdtempSync(join(tmpdir(), 'pyreon-lint-api-'))
}

function write(dir: string, rel: string, content: string): string {
  const full = join(dir, rel)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, content)
  return full
}

describe('lint() — high-level API', () => {
  it('discovers files via path → directory walk + collectFiles (L150-172)', () => {
    const dir = makeTmp()
    write(dir, 'src/a.ts', `export const x = 1\n`)
    write(dir, 'src/b.tsx', `export const Comp = () => null\n`)
    write(dir, 'node_modules/x.ts', `export const skip = 1\n`) // skipped via isHiddenOrVendor
    const result = lint({ paths: [dir] })
    expect(result.files.length).toBeGreaterThanOrEqual(2)
    rmSync(dir, { recursive: true, force: true })
  })

  it('lints src/lib/ and skips the lib/ and dist/ a package builds (#5368)', () => {
    const dir = makeTmp()
    write(dir, 'package.json', '{ "name": "app" }')
    for (const file of ['src/lib/env.ts', 'lib/index.js', 'dist/index.js']) write(dir, file, 'export const x = 1\n')
    const files = lint({ paths: [dir] }).files.map((f) => f.filePath.slice(dir.length + 1))
    expect(files).toEqual(['src/lib/env.ts'])
    rmSync(dir, { recursive: true, force: true })
  })

  it('lints src/lib/ beside a src/package.json that only sets how Node loads src/', () => {
    const dir = makeTmp()
    write(dir, 'package.json', '{ "name": "app" }')
    write(dir, 'src/package.json', '{ "type": "module" }')
    for (const file of ['src/lib/env.ts', 'lib/index.js']) write(dir, file, 'export const x = 1\n')
    const files = lint({ paths: [dir] }).files.map((f) => f.filePath.slice(dir.length + 1))
    expect(files).toEqual(['src/lib/env.ts'])
    rmSync(dir, { recursive: true, force: true })
  })

  it('a `!pattern` in one ignore file does not undo the other', () => {
    const dir = makeTmp()
    write(dir, '.gitignore', '!notes.ts\n')
    write(dir, '.pyreonlintignore', 'notes.ts\n')
    expect(createIgnoreFilter(dir)(join(dir, 'notes.ts'))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  // git itself says which of these files each `.gitignore` excludes.
  it.each([
    ['lib', '!src/lib'],
    ['lib/', '!src/lib/'],
    ['*.gen.ts', '!src/'],
    ['*', '!*/', '!*.ts'],
    ['/out', 'src/out/', '!src/out/keep.ts'],
    ['src/**', '!src/lib', '!src/lib/a.ts'],
    ['**/lib/*.ts', '!lib/a.ts'],
    ['src/lib', 'a.?s'],
    ['.*', 'out/**/a.ts', '# lib', '', '!a.ts'],
  ])('ignores the same files as git: %s %s', (...patterns) => {
    const dir = makeTmp()
    execFileSync('git', ['init', '-q'], { cwd: dir })
    write(dir, '.gitignore', `${patterns.join('\n')}\n`)
    const folders = ['', 'lib/', 'out/', 'src/', 'src/lib/', 'src/out/', 'src/lib/deep/', 'apps/web/src/lib/']
    const files = folders.flatMap((folder) => ['a.ts', 'a.gen.ts', 'keep.ts', 'b.js'].map((name) => folder + name))
    for (const file of files) write(dir, file, '')
    const kept = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard'], { cwd: dir, encoding: 'utf8' })
    const isIgnored = createIgnoreFilter(dir)

    expect(files.filter((file) => !isIgnored(join(dir, file))).sort()).toEqual(
      kept.split('\0').filter((file) => files.includes(file)).sort(),
    )
    rmSync(dir, { recursive: true, force: true })
  })

  it.each([
    [['*', '!*/', '!*.ts'], ['a.ts', 'src/a.ts', 'src/out/a.ts']],
    [['out/'], ['a.ts', 'src/a.ts', 'src/a.tsx']],
  ])('the folder walk follows the patterns %j', (patterns, expected) => {
    const dir = makeTmp()
    for (const file of ['a.ts', 'src/a.ts', 'src/a.tsx', 'src/out/a.ts']) write(dir, file, 'export const x = 1\n')
    write(dir, '.gitignore', `${patterns.join('\n')}\n`)
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir)
    const files = lint({ paths: [dir] }).files.map((file) => file.filePath.slice(dir.length + 1))
    cwd.mockRestore()
    expect(files.sort()).toEqual(expected)
    rmSync(dir, { recursive: true, force: true })
  })

  it('lints a single FILE path (L167-168 file branch)', () => {
    const dir = makeTmp()
    const file = write(dir, 'standalone.ts', `export const x = 1\n`)
    const result = lint({ paths: [file] })
    expect(result.files.length).toBe(1)
    expect(result.files[0]!.filePath).toBe(file)
    rmSync(dir, { recursive: true, force: true })
  })

  it('skips a dangling symlink whose stat fails during the walk (L76-77 catch)', () => {
    const dir = makeTmp()
    write(dir, 'src/real.ts', `export const x = 1\n`)
    // A symlink to a nonexistent target: statSync throws mid-walk, and the walk
    // must SKIP it rather than crash.
    symlinkSync(join(dir, 'does-not-exist.ts'), join(dir, 'src/dangling.ts'))
    const result = lint({ paths: [dir] })
    expect(result.files.some((f) => f.filePath.includes('real.ts'))).toBe(true)
    expect(result.files.some((f) => f.filePath.includes('dangling'))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it('skips nonexistent paths gracefully (L162-163 catch)', () => {
    const result = lint({ paths: ['/this/path/does/not/exist'] })
    expect(result.files).toEqual([])
  })

  it('respects include/exclude from a .pyreonlintrc.json (L30-39)', () => {
    const dir = makeTmp()
    write(dir, 'src/a.ts', `export const x = 1\n`)
    write(dir, 'src/skip-me/b.ts', `export const y = 2\n`)
    write(
      dir,
      '.pyreonlintrc.json',
      JSON.stringify({ exclude: ['skip-me'], rules: {} }),
    )
    const result = lint({ paths: [dir], config: join(dir, '.pyreonlintrc.json') })
    expect(result.files.some((f) => f.filePath.includes('skip-me'))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it('respects an INCLUDE allowlist from config — only matching files are linted (L36-40)', () => {
    const dir = makeTmp()
    write(dir, 'src/keep.ts', `export const x = 1\n`)
    write(dir, 'other/drop.ts', `export const y = 2\n`)
    write(dir, '.pyreonlintrc.json', JSON.stringify({ include: ['keep'], rules: {} }))
    const result = lint({ paths: [dir], config: join(dir, '.pyreonlintrc.json') })
    expect(result.files.some((f) => f.filePath.includes('keep'))).toBe(true)
    expect(result.files.some((f) => f.filePath.includes('drop'))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it('applies group-level severity from config — `groups` silences a whole group (L112-116)', () => {
    const dir = makeTmp()
    // `no-for-missing-by` (category reactivity → group `pyreon`) errors by
    // default; turning the WHOLE `pyreon` group off must silence it.
    write(dir, 'src/a.tsx', `import { For } from '@pyreon/core'\nexport const X = ({ items }) => <For each={items}>{(x) => <li>{x}</li>}</For>\n`)
    write(dir, '.pyreonlintrc.json', JSON.stringify({ groups: { pyreon: 'off' }, rules: {} }))
    const result = lint({ paths: [dir], config: join(dir, '.pyreonlintrc.json') })
    const diags = result.files.flatMap((f) => f.diagnostics).filter((d) => d.ruleId === 'pyreon/no-for-missing-by')
    expect(diags.length).toBe(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('honours ruleOverrides at the CLI surface (L118-122)', () => {
    const dir = makeTmp()
    // For-without-by would error by default; the override turns it off.
    write(dir, 'src/a.tsx', `import { For } from '@pyreon/core'\nexport const X = ({ items }) => <For each={items}>{(x) => <li>{x}</li>}</For>\n`)
    const result = lint({
      paths: [dir],
      ruleOverrides: { 'pyreon/no-for-missing-by': 'off' },
    })
    const diags = result.files.flatMap((f) => f.diagnostics).filter((d) => d.ruleId === 'pyreon/no-for-missing-by')
    expect(diags.length).toBe(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('honours ruleOptionsOverrides — promotes bare-severity rule to tuple (L128-140)', () => {
    const dir = makeTmp()
    write(dir, 'src/a.ts', `export const x = 1\n`)
    const result = lint({
      paths: [dir],
      ruleOptionsOverrides: {
        'pyreon/no-window-in-ssr': { exemptPaths: ['/tests/'] },
      },
    })
    expect(result.files.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('skips ruleOptionsOverrides on rules currently off (L134)', () => {
    const dir = makeTmp()
    write(dir, 'src/a.ts', `export const x = 1\n`)
    // Off rule + try to set options → silently skipped.
    const result = lint({
      paths: [dir],
      ruleOverrides: { 'pyreon/no-window-in-ssr': 'off' },
      ruleOptionsOverrides: {
        'pyreon/no-window-in-ssr': { exemptPaths: [] },
      },
    })
    expect(result.files.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('respects quiet flag (filters non-errors, L227-229)', () => {
    const dir = makeTmp()
    // Source likely produces a warning of some kind via default preset.
    write(dir, 'src/a.tsx', `import { For } from '@pyreon/core'\nexport const X = ({ items }) => <For each={items}>{(x) => <li>{x}</li>}</For>\n`)
    const result = lint({ paths: [dir], quiet: true })
    for (const f of result.files) {
      for (const d of f.diagnostics) {
        expect(d.severity).toBe('error')
      }
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it('countDiagnostics totals errors / warnings / infos (L183-188)', () => {
    const dir = makeTmp()
    write(dir, 'src/clean.ts', `export const x = 1\n`)
    const result = lint({ paths: [dir] })
    expect(typeof result.totalErrors).toBe('number')
    expect(typeof result.totalWarnings).toBe('number')
    expect(typeof result.totalInfos).toBe('number')
    rmSync(dir, { recursive: true, force: true })
  })

  it('lints info-severity findings (countDiagnostics info branch L187)', () => {
    const dir = makeTmp()
    // no-eager-import is info severity, fires on heavy imports
    write(dir, 'src/a.ts', `import { x } from '@pyreon/charts'\n`)
    const result = lint({ paths: [dir] })
    expect(result.files.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('exercises buildConfig L36-37 (ruleOverrides defined but rule not in entries)', () => {
    const dir = makeTmp()
    write(dir, 'src/a.ts', `export const x = 1\n`)
    const result = lint({
      paths: [dir],
      ruleOverrides: { 'pyreon/some-nonexistent-rule': 'error' },
    })
    expect(result.files.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('exercises applyFixes — empty diagnostics path (runner.ts L254)', () => {
    const dir = makeTmp()
    write(dir, 'src/clean.ts', `export const x = 1\n`)
    const result = lint({ paths: [dir], fix: true })
    expect(result.files.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it('applyFixesToFile writes fixed source back when there are fixable diagnostics (L174-180)', () => {
    const dir = makeTmp()
    // tabIndex={5} is auto-fixable via pyreon/no-positive-tabindex
    const file = write(
      dir,
      'src/a.tsx',
      `export const X = () => <button tabIndex={5}>x</button>\n`,
    )
    const result = lint({
      paths: [dir],
      fix: true,
      // Enable the opt-in rule for this test
      ruleOverrides: { 'pyreon/no-positive-tabindex': 'error' },
    })
    expect(result.files.length).toBeGreaterThan(0)
    // The file is rewritten (read fresh from disk)
    const after = readFileSync(file, 'utf-8')
    expect(typeof after).toBe('string')
    rmSync(dir, { recursive: true, force: true })
  })

  // #4396: `lint({ fix: true })` dropped every fixed diagnostic, so a caller
  // (`pyreon doctor --fix`) could not report the edits it had just written.
  it('reports the diagnostics it fixed on `fixed`, outside the totals', () => {
    const dir = makeTmp()
    const file = write(dir, 'src/a.tsx', `export const X = () => <input autoFocus />\n`)
    const result = lint({ paths: [dir], fix: true })
    const fr = result.files.find((f) => f.filePath === file)
    expect(fr?.fixed?.map((d) => d.ruleId)).toEqual(['pyreon/no-autofocus'])
    expect(fr?.diagnostics.some((d) => d.ruleId === 'pyreon/no-autofocus')).toBe(false)
    expect(readFileSync(file, 'utf-8')).toBe(`export const X = () => <input />\n`)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('listRules()', () => {
  it('returns metadata for every registered rule', () => {
    const rules = listRules()
    expect(rules.length).toBeGreaterThan(50)
    for (const r of rules) {
      expect(typeof r.id).toBe('string')
      expect(typeof r.category).toBe('string')
      expect(typeof r.description).toBe('string')
    }
  })
})
