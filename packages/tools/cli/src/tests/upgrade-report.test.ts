/**
 * What `pyreon upgrade` says about the codemods, as text and with `--json`: the places left to the author (`byHand`), a
 * remark about the whole change (`note`), and the code no codemod read (`skipped`).
 */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AnyCodemod, CODEMODS, type Codemod, type CodemodResult, type ProjectCodemod, runCodemods, selectCodemods } from '../codemods'
import { sameLine } from '../codemods/apply'
import { UpgradeStopped } from '../codemods/stop'
import { upgrade } from '../upgrade'

/** `old()` becomes `next()`, below a new first line. `maybe()` is for the author. */
const rename: Codemod = {
  id: 'rename-old',
  package: '@pyreon/core',
  introducedIn: '0.55.0',
  description: 'Rename old() to next().',
  matches: (path) => path.endsWith('.ts'),
  transform: (source) => (source.includes('old()') ? `// migrated\n${source.replaceAll('old()', 'next()')}` : null),
  byHand: (source) =>
    source.split('\n').flatMap((text, i) => (text.includes('maybe()') ? [{ line: i + 1, message: 'call next() here yourself' }] : [])),
}

/** Sees every file at once, after the others. */
const typed: ProjectCodemod = {
  id: 'a-typed',
  package: '@pyreon/core',
  introducedIn: '0.55.0',
  description: 'Reads the types.',
  matches: rename.matches,
  transformProject: (_root, files) => ({
    files: [],
    byHand: files.map((f) => ({ path: f.path, line: f.source.split('\n').indexOf('last()') + 1, message: f.source.includes('next()') ? 'after' : 'before' })),
  }),
}

let root: string
let log: string[]

const write = (path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

/** Run `pyreon upgrade` across 0.55.0 with these codemods as the only ones. */
function run(codemods: readonly AnyCodemod[], options: { write?: boolean; json?: boolean; exact?: boolean } = {}): { code: number; text: string } {
  const list = CODEMODS as AnyCodemod[]
  const all = list.splice(0, list.length, ...codemods)
  log = []
  try {
    const code = upgrade({ cwd: root, to: '0.55.0', ...options })

    return { code, text: log.join('\n') }
  } finally {
    list.splice(0, list.length, ...all)
  }
}

const json = (codemods: readonly AnyCodemod[]): { codemods: Omit<CodemodResult, 'files'>[]; skipped: string[] } =>
  JSON.parse(run(codemods, { json: true }).text)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-report-'))
  write('package.json', JSON.stringify({ dependencies: { '@pyreon/core': '0.54.0' } }))
  vi.spyOn(console, 'log').mockImplementation((text) => void log.push(String(text)))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('byHand: a place left to the author', () => {
  it('has file and line, in the text and in --json, and the exit code is 2', () => {
    write('src/a.ts', 'one()\nmaybe()\n')
    const { code, text } = run([rename])
    expect(code).toBe(2)
    expect(text).toContain('by hand: the codemods leave this place to you:')
    expect(text).toContain('src/a.ts:2: call next() here yourself (rename-old)')
    expect(text).toContain('once --write has raised the versions')
    expect(json([rename]).codemods).toEqual([
      { id: 'rename-old', files: [], byHand: [{ path: 'src/a.ts', line: 2, message: 'call next() here yourself' }] },
    ])
  })

  it('names the line of the file on disk: before the change in a dry run, after it with --write', () => {
    write('src/a.ts', 'old()\nmaybe()\nmaybe()\n')
    const dry = run([rename]).text
    expect(dry).toContain('these 2 places')
    expect(dry).toContain('src/a.ts:2: ')
    expect(dry).toContain('src/a.ts:3: ')
    const written = run([rename], { write: true })
    expect(written.code).toBe(2)
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe('// migrated\nnext()\nmaybe()\nmaybe()\n')
    expect(written.text).toContain('src/a.ts:3: ')
    expect(written.text).toContain('src/a.ts:4: ')
    expect(written.text).toContain('from the new versions on')
  })

  it('also for a codemod that sees the whole project: it runs last, on the text of the others', () => {
    write('src/a.ts', 'old()\nlast()\n')
    const selected = selectCodemods('0.54.0', '0.55.0', [typed, rename])
    expect(selected.map((c) => c.id)).toEqual(['rename-old', 'a-typed'])
    // It read the line as 3, below the line that `rename-old` adds.
    expect(runCodemods(root, selected)[1]!.byHand).toEqual([{ path: 'src/a.ts', line: 2, message: 'after' }])
    expect(runCodemods(root, selected, { isWritten: true })[1]!.byHand).toEqual([{ path: 'src/a.ts', line: 3, message: 'after' }])
  })

  it('a codemod for the whole project that fails stops the upgrade: with raised versions it would never run again', () => {
    write('src/a.ts', 'old()\n')
    const broken: ProjectCodemod = {
      ...typed,
      transformProject: () => {
        throw new Error('boom')
      },
    }
    const manifest = readFileSync(join(root, 'package.json'), 'utf8')
    const { code, text } = run([broken, rename], { write: true, json: true })
    expect(code).toBe(1)
    expect(JSON.parse(text)).toEqual({ ok: false, reason: 'stopped', changes: [], message: 'a-typed: the codemod failed: boom. Nothing was changed. Please report it: https://github.com/pyreon/pyreon/issues' })
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe('old()\n')
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest)
  })

  it('names each package.json of a workspace that stays on an older version', () => {
    write('packages/a/package.json', JSON.stringify({ dependencies: { '@pyreon/core': '^0.54.0' } }))
    write('packages/a/src/a.ts', 'old()\n')
    write('packages/b/package.json', JSON.stringify({ dependencies: { '@pyreon/core': '^0.55.0' } }))
    write('packages/c/package.json', JSON.stringify({ dependencies: { '@pyreon/core': 'workspace:*' } }))
    write('packages/d/package.json', '{{#if x}}')
    const { code, text } = run([rename], { write: true })
    expect(code).toBe(1)
    expect(text).toContain('not raised: ')
    expect(text.match(/^ +packages\/.*package\.json$/gm)).toEqual(['    packages/a/package.json'])
    expect((JSON.parse(run([rename], { json: true }).text) as { notRaised: string[] }).notRaised).toEqual(['packages/a/package.json'])
    // Its code waits for its versions, so the same command in that folder does both.
    expect(readFileSync(join(root, 'packages/a/src/a.ts'), 'utf8')).toBe('old()\n')
    root = join(root, 'packages/a')
    try {
      const again = run([rename], { write: true })
      expect(again.text).not.toContain('not raised')
      expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe('// migrated\nnext()\n')
      expect(readFileSync(join(root, 'package.json'), 'utf8')).toContain('^0.55.0')
    } finally {
      root = join(root, '../..')
    }
  })

  it('a codemod that cannot do its work in this project stops all of it: no source changes, and no version', () => {
    write('src/a.ts', 'old()\n')
    const manifest = readFileSync(join(root, 'package.json'), 'utf8')
    const stopped: ProjectCodemod = {
      ...typed,
      transformProject: () => {
        throw new UpgradeStopped('[Pyreon] install first.')
      },
    }
    const errors: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((text) => void errors.push(String(text)))
    try {
      expect(run([rename, stopped], { write: true })).toEqual({ code: 1, text: '' })
      // A message, not a stack trace.
      expect(errors).toEqual([expect.stringMatching(/pyreon upgrade . install first\. Nothing was changed\.$/)])
      const { code, text } = run([rename, stopped], { write: true, json: true })
      expect(code).toBe(1)
      expect(JSON.parse(text)).toEqual({ ok: false, reason: 'stopped', message: 'install first. Nothing was changed.', changes: [] })
      expect(errors).toHaveLength(1)
    } finally {
      spy.mockRestore()
    }
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe('old()\n')
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest)
  })
})

describe('a file that does not parse', () => {
  const BROKEN = '<<<<<<< HEAD\nold()\n=======\nold(1)\n>>>>>>> topic\n'

  it('is listed and stays as it is, also for a codemod that sees the whole project; the others are written', () => {
    write('src/a.ts', BROKEN)
    write('src/b.ts', 'old()\n')
    const whole: ProjectCodemod = {
      ...typed,
      transformProject: (_root, files) => ({ files: files.map((f) => ({ path: f.path, next: `${f.source}// seen\n` })), byHand: files.map((f) => ({ path: f.path, line: 1, message: 'look' })) }),
    }
    const { code, text } = run([rename, whole], { write: true })
    expect(code).toBe(2)
    expect(text.match(/src\/a\.ts:1: the file does not parse \(Merge conflict marker encountered\)/g)).toHaveLength(2)
    expect(text).not.toContain('src/a.ts:1: look')
    expect(text).toContain('src/b.ts:1: look')
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe(BROKEN)
    expect(readFileSync(join(root, 'src/b.ts'), 'utf8')).toBe('// migrated\nnext()\n// seen\n')
  })
})

describe('a file that cannot be written', () => {
  it.each([false, true])('leaves the versions as they are, so the next run does the rest (json: %s)', (isJson) => {
    write('src/a.ts', 'old()\nmaybe()\n')
    write('src/b.ts', 'old()\n')
    const manifest = readFileSync(join(root, 'package.json'), 'utf8')
    chmodSync(join(root, 'src/b.ts'), 0o444)
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((text) => void errors.push(String(text)))
    const { code, text } = run([rename], { write: true, json: isJson })
    expect(code).toBe(1)
    expect(isJson ? (JSON.parse(text) as { message: string }).message : errors.join('\n')).toMatch(/src\/b\.ts.*The versions are not raised/)
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest)
    // `a.ts` is changed, so this run is the only one that knows its places.
    const places = [{ path: 'src/a.ts', line: 3, message: 'call next() here yourself' }]
    if (isJson) expect((JSON.parse(text) as { codemods: object[] }).codemods).toMatchObject([{ id: 'rename-old', byHand: places }])
    else {
      expect(text).toContain('src/a.ts:3: call next() here yourself (rename-old)')
      expect(text).toContain('does not find all of these places again')
      expect(text).not.toContain('from the new versions on')
    }
    write('src/a.ts', readFileSync(join(root, 'src/a.ts'), 'utf8').replace('maybe()\n', ''))
    chmodSync(join(root, 'src/b.ts'), 0o644)
    expect(run([rename], { write: true, json: isJson }).code).toBe(0)
    expect(readFileSync(join(root, 'src/a.ts'), 'utf8')).toBe('// migrated\nnext()\n')
    expect(readFileSync(join(root, 'src/b.ts'), 'utf8')).toBe('// migrated\nnext()\n')
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toContain('"@pyreon/core": "0.55.0"')
  })
})

describe('what the report covers', () => {
  it('is said at the end of a run with codemods, also when they found nothing', () => {
    expect(run([rename]).text).toContain('not every use of a changed name')
    expect(run([rename]).text).toContain('https://pyreon.dev/docs/upgrading-to-v1')
    expect(run([]).text).not.toContain('not every use')
  })

  it('the command it prints for --write keeps --to and --exact', () => {
    expect(run([]).text).toContain('npx @pyreon/cli@latest upgrade --to 0.55.0 --write')
    expect(run([], { exact: true }).text).toContain('npx @pyreon/cli@latest upgrade --to 0.55.0 --exact --write')
  })
})

describe('note: a remark about the whole change', () => {
  const noted: Codemod = { ...rename, note: 'next() also counts.' }

  it('is printed and in --json when the codemod changed something, and leaves the exit code at 0', () => {
    write('src/a.ts', 'old()\n')
    const { code, text } = run([noted])
    expect(code).toBe(0)
    expect(text).toContain('note (rename-old): next() also counts.')
    expect(text).not.toContain('by hand')
    expect(json([noted]).codemods).toEqual([{ id: 'rename-old', files: ['src/a.ts'], byHand: [], note: 'next() also counts.' }])
  })

  it('is left out when the codemod found nothing', () => {
    write('src/a.ts', 'one()\n')
    expect(run([noted]).text).not.toContain('note')
    expect(json([noted]).codemods).toEqual([{ id: 'rename-old', files: [], byHand: [] }])
  })
})

describe('skipped: code that no codemod read', () => {
  it('is a list of its own in the text and in --json, and leaves the exit code at 0', () => {
    write('lib/a.ts', 'old()\n')
    write('src/lib/a.ts', 'old()\n')
    write('dist/style.css', '')
    const { code, text } = run([rename], { write: true })
    expect(code).toBe(0)
    expect(text).toContain('The codemods did not read lib/.')
    expect(text).toContain('migrate it by hand: https://pyreon.dev/docs/cli#upgrade-codemods')
    expect(readFileSync(join(root, 'lib/a.ts'), 'utf8')).toBe('old()\n')
    expect(readFileSync(join(root, 'src/lib/a.ts'), 'utf8')).toContain('next()')
    write('package.json', JSON.stringify({ dependencies: { '@pyreon/core': '0.54.0' } }))
    expect(json([rename]).skipped).toEqual(['lib/'])
  })

  it('is empty when the upgrade crosses no codemod', () => {
    write('lib/a.ts', 'old()\n')
    expect(run([]).text).not.toContain('did not read')
    expect(json([]).skipped).toEqual([])
  })
})

describe('the line of a place in another version of its file', () => {
  it.each([
    ['the same text', 'a\nb', 2, 'a\nb', 2],
    ['a line added above', 'a\nb', 2, 'x\na\nb', 3],
    ['a line removed above', 'x\na\nb', 3, 'a\nb', 2],
    ['the line itself changed: as far below the last one that did not', 'a\nb', 2, 'x\na\nB', 3],
    ['equal lines keep their order', 'x\n}\ny\n}', 4, 'new\nx\n}\ny\n}', 5],
    ['every line changed', 'a\nb', 2, 'X', 1],
    ['other line endings', 'a\nb', 2, 'x\r\na\r\nb', 3],
  ])('%s', (_, source, line, target, expected) => {
    expect(sameLine(source, line, target)).toBe(expected)
  })
})
