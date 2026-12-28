import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CODEMODS, type Codemod, type ProjectCodemod, runCodemods, selectCodemods } from '../codemods'
import { uiCoreUseColorMode } from '../codemods/ui-core-use-color-mode'
import { zeroPlaceholderColor } from '../codemods/zero-placeholder-color'
import { zeroRemoveViteOption } from '../codemods/zero-remove-vite-option'
import { projectFiles } from '../project-files'
import { upgrade } from '../upgrade'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const CONFIG = `import { defineConfig } from 'vite'
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'

export default defineConfig({
  plugins: [pyreon(), zero({ mode: 'ssg', vite: { server: { port: 3000 } }, base: '/' })],
})
`

function project(zeroRange: string): string {
  const d = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-codemod-'))
  dirs.push(d)
  writeFileSync(
    join(d, 'package.json'),
    JSON.stringify({ dependencies: { '@pyreon/zero': zeroRange, '@pyreon/core': zeroRange } }),
  )
  writeFileSync(join(d, 'vite.config.ts'), CONFIG)
  mkdirSync(join(d, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(d, 'node_modules', 'x', 'vite.config.ts'), CONFIG)
  return d
}

describe('which files the codemods read', () => {
  const files = (names: string[]): string => {
    const root = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-files-'))
    dirs.push(root)
    for (const name of names) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), "import { useMode } from '@pyreon/ui-core'\nexport function Card() {\n  const mode = useMode()\n  return mode\n}\n")
    }

    return root
  }

  it('src/lib/ is read like src/ui/, and a lib/ or dist/ beside a package.json is not', () => {
    const own = ['src/dist/d.ts', 'src/lib/a.tsx', 'src/ui/a.tsx']
    const nested = ['packages/kit/src/dist/d.ts', 'packages/kit/src/index.ts']
    const built = ['dist/a.js', 'lib/a.js', 'packages/kit/dist/index.js', 'packages/kit/lib/index.js']
    const root = files([...own, ...nested, ...built, 'node_modules/x/a.js'])
    writeFileSync(join(root, 'package.json'), '{}')
    writeFileSync(join(root, 'packages/kit/package.json'), '{ "name": "kit", "exports": "./lib/index.js" }')
    expect(projectFiles(root, { only: (path) => !path.endsWith('.json') })).toEqual([...nested, ...own])
    // Each file has the hook, so each one is changed or listed for the author. The package below has versions of its own.
    const [result] = runCodemods(root, [uiCoreUseColorMode])
    expect([...new Set([...(result?.files ?? []), ...(result?.byHand ?? [])].map((f) => f.path))].sort()).toEqual(own)
  })

  it('a package of this repository: its source, not its built lib/', () => {
    const root = join(import.meta.dirname, '../../../../core/core')
    const read = projectFiles(root)
    expect(read).toContain('src/index.ts')
    expect(read.filter((path) => path.startsWith('lib/'))).toEqual([])
  })
})

describe('codemod registry', () => {
  it('ids are unique kebab-case and versions are x.y.z', () => {
    const ids = CODEMODS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of CODEMODS) {
      expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(c.introducedIn).toMatch(/^\d+\.\d+\.\d+$/)
    }
  })

  it('selects exactly the codemods an upgrade crosses, oldest first', () => {
    const mk = (id: string, v: string): Codemod => ({ ...zeroRemoveViteOption, id, introducedIn: v })
    const all = [mk('b', '0.53.0'), mk('a', '0.52.0'), mk('c', '0.60.0')]
    expect(selectCodemods('0.51.0', '0.53.0', all).map((c) => c.id)).toEqual(['a', 'b'])
    expect(selectCodemods('0.52.0', '0.53.0', all).map((c) => c.id)).toEqual(['b'])
    expect(selectCodemods('0.53.0', '0.53.0', all)).toEqual([])
  })

  it('a codemod that reads the types runs last and gets the text of the ones before it', () => {
    const d = project('^0.50.0')
    const typed: ProjectCodemod = {
      ...zeroRemoveViteOption,
      id: 'a-typed',
      introducedIn: '0.51.0',
      transformProject: (_root, files) => ({ files: [], byHand: files.map((f) => ({ path: f.path, line: 1, message: f.source.includes('Removed by') ? 'after' : 'before' })) }),
    }
    const selected = selectCodemods('0.50.0', '0.53.0', [typed, zeroRemoveViteOption])
    expect(selected.map((c) => c.id)).toEqual(['zero-remove-vite-option', 'a-typed'])
    expect(runCodemods(d, selected)[1]!.byHand).toEqual([{ path: 'vite.config.ts', line: 1, message: 'after' }])
  })
})

describe('zero-remove-vite-option', () => {
  it('removes the vite property from zero({...}) and keeps it as a comment', () => {
    const out = zeroRemoveViteOption.transform(CONFIG, 'vite.config.ts')
    expect(out).not.toBeNull()
    expect(out).not.toMatch(/^\s*vite:/m)
    expect(out).toContain("zero({ mode: 'ssg', // Removed by `pyreon upgrade`")
    expect(out).toMatch(/^ *base: '\/' }\)/m)
    expect(out).toContain('// vite: { server: { port: 3000 } }')
  })

  it('is idempotent and leaves a vite key outside zero() alone', () => {
    const once = zeroRemoveViteOption.transform(CONFIG, 'vite.config.ts') as string
    expect(zeroRemoveViteOption.transform(once, 'vite.config.ts')).toBeNull()
    const other = "export default { vite: 1, plugins: [other({ vite: 2 })] }\nzero()\n"
    expect(zeroRemoveViteOption.transform(other, 'vite.config.ts')).toBeNull()
  })

  it('removes a multi-line vite property without breaking the object', () => {
    const src = "zero({\n  mode: 'ssr',\n  vite: {\n    server: { port: 1 },\n  },\n  base: '/x/',\n})\n"
    const out = zeroRemoveViteOption.transform(src, 'vite.config.ts') as string
    // The result must still parse as an object with the other keys intact.
    const obj = new Function('zero', `return ${out.replace(/;?\s*$/, '')}`)((o: unknown) => o) as Record<string, unknown>
    expect(obj).toEqual({ mode: 'ssr', base: '/x/' })
  })

  it('keeps what stands behind the option on the same line', () => {
    const read = (src: string): unknown =>
      new Function('zero', `return ${zeroRemoveViteOption.transform(src, 'vite.config.ts')}`)((o: unknown) => o)
    expect(read(`zero({ mode: 'ssr', vite: { a: 1 }, base: '/x/' })`)).toEqual({ mode: 'ssr', base: '/x/' })
    expect(read(`zero({ mode: 'ssr', vite: { a: 1 } })`)).toEqual({ mode: 'ssr' })
    expect(read(`zero({\n  vite: { a: 1 }, /* two\n  lines */ base: '/x/',\n})`)).toEqual({ base: '/x/' })
  })
})

describe('zero-placeholder-color', () => {
  it("rewrites placeholder: 'dominant-color' to 'color', keeping the quote style", () => {
    const src = `imagePlugin({ placeholder: 'dominant-color' })\nimagePlugin({ "placeholder": "dominant-color" })\n`
    expect(zeroPlaceholderColor.transform(src, 'vite.config.ts')).toBe(
      `imagePlugin({ placeholder: 'color' })\nimagePlugin({ "placeholder": "color" })\n`,
    )
  })

  it('is idempotent and leaves other dominant-color strings alone', () => {
    expect(zeroPlaceholderColor.transform(`imagePlugin({ placeholder: 'color' })`, 'a.ts')).toBeNull()
    const other = `const label = 'dominant-color'\nconst o = { kind: 'dominant-color', placeholder: 'blur' }\n`
    expect(zeroPlaceholderColor.transform(other, 'a.ts')).toBeNull()
  })

  it('handles TSX sources', () => {
    const src = `export const C = () => <div>{cfg({ placeholder: 'dominant-color' })}</div>\n`
    expect(zeroPlaceholderColor.transform(src, 'a.tsx')).toContain(`placeholder: 'color'`)
  })
})

describe('pyreon upgrade runs the codemods it crosses', () => {
  it('--json lists pending codemods; a dry run does not write', () => {
    const d = project('^0.51.0')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: d, to: '0.52.0', json: true })).toBe(0)
    const out = JSON.parse(String(log.mock.calls[0]?.[0])) as { codemods: { id: string; files: string[] }[]; skipped: string[] }
    expect(out.codemods).toEqual([{ id: 'zero-remove-vite-option', files: ['vite.config.ts'], byHand: [] }])
    expect(out.skipped).toEqual([])
    expect(readFileSync(join(d, 'vite.config.ts'), 'utf-8')).toBe(CONFIG)
  })

  it('--write applies it (and never touches node_modules)', () => {
    const d = project('^0.51.0')
    vi.spyOn(console, 'log').mockImplementation(() => {})
    upgrade({ cwd: d, to: '0.52.0', write: true })
    expect(readFileSync(join(d, 'vite.config.ts'), 'utf-8')).not.toMatch(/^\s*[^/\s].*\bvite:/m)
    expect(readFileSync(join(d, 'node_modules', 'x', 'vite.config.ts'), 'utf-8')).toBe(CONFIG)
  })

  it('prints what a codemod leaves to the developer, with file and line', () => {
    const d = project('^0.59.0')
    writeFileSync(join(d, 'list.ts'), `import { useSearchParams } from '@pyreon/router'\nexport const params = () => useSearchParams()\n`)
    // The codemod reads the types of the installed packages, and stops when one is missing.
    rmSync(join(d, 'vite.config.ts'))
    const form = join(d, 'node_modules/@pyreon/form')
    mkdirSync(form, { recursive: true })
    writeFileSync(join(form, 'package.json'), '{"name":"@pyreon/form","version":"0.59.0","types":"index.d.ts"}')
    writeFileSync(join(form, 'index.d.ts'), 'export declare function useForm(): object\n')
    const router = join(d, 'node_modules/@pyreon/router')
    mkdirSync(router, { recursive: true })
    writeFileSync(join(router, 'package.json'), '{"name":"@pyreon/router","version":"0.59.0","types":"index.d.ts"}')
    writeFileSync(join(router, 'index.d.ts'), 'export declare function useSearchParams(): object\n')
    writeFileSync(join(d, 'form.ts'), `import { useForm } from '@pyreon/form'\nexport const busy = (f: any) => f.isSubmitting()\nexport { useForm }\n`)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: d, to: '0.60.0' })).toBe(2)
    const out = log.mock.calls.map((c) => String(c[0])).join('\n')
    expect(out).toContain('the codemods leave these 2 places to you')
    expect(out).toContain('list.ts:2: `useSearchParams` is gone')
    expect(out).toContain('form.ts:2: `isSubmitting` of a value without a type: if it comes from @pyreon/form, it is `pending` now')
  })

  it('says why no codemod ran when the versions were raised by hand', () => {
    const d = project('^0.60.0')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: d, to: '0.60.0' })).toBe(0)
    const out = log.mock.calls.map((c) => String(c[0])).join('\n')
    expect(out).toContain('No codemod ran')
    expect(out).toContain('upgrading-to-v1#the-versions-are-raised-already')
    log.mockClear()
    upgrade({ cwd: d, to: '0.60.0', json: true })
    expect((JSON.parse(String(log.mock.calls[0]?.[0])) as { note: string }).note).toContain('No codemod ran')
  })

  it('goes from below 0.55 to 0.60 at once: the path a codemod wrote just now is not one the project lacks', () => {
    const d = project('^0.54.0')
    rmSync(join(d, 'vite.config.ts'))
    const core = join(d, 'node_modules/@pyreon/core')
    mkdirSync(core, { recursive: true })
    writeFileSync(join(core, 'package.json'), '{"name":"@pyreon/core","version":"0.54.0","types":"index.d.ts"}')
    writeFileSync(join(core, 'index.d.ts'), 'export declare function _pickProps(): object\n')
    writeFileSync(join(d, 'a.ts'), `import { _pickProps } from '@pyreon/core'\nexport const isSubmitting = _pickProps\n`)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(upgrade({ cwd: d, to: '0.60.0', write: true })).toBe(0)
    expect(readFileSync(join(d, 'a.ts'), 'utf8')).toContain(`from '@pyreon/core/internal'`)
    // The same path in the file on disk is one the project lacks.
    const own = project('^0.54.0')
    rmSync(join(own, 'vite.config.ts'))
    writeFileSync(join(own, 'a.ts'), `import { _pickProps } from '@pyreon/core/internal'\nexport const isSubmitting = _pickProps\n`)
    expect(upgrade({ cwd: own, to: '0.60.0', write: true })).toBe(1)
    expect(String(errors.mock.calls[0]?.[0])).toContain('@pyreon/core/internal')
  })

  it('an upgrade that does not cross the version runs nothing', () => {
    const d = project('^0.52.0')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    upgrade({ cwd: d, to: '0.53.0', json: true })
    const out = JSON.parse(String(log.mock.calls[0]?.[0])) as { codemods: unknown[] }
    expect(out.codemods).toEqual([])
  })
})
