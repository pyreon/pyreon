/**
 * The engine as `scripts/one-name.ts` runs it on this repository (`link`): the packages are sources, so the declarations
 * change with the code that reads them.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { renameNames } from '../codemods/one-name/engine'
import { NAME_CHANGES } from '../codemods/one-name/names'
import { sharingLibraries } from './shared-libraries'

const { createCompilerHost } = sharingLibraries(ts)

/** Rename a tree of packages: `<package>/<file>` to its source. */
function renamed(tree: Readonly<Record<string, string>>, assume?: string): Record<string, string> {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-own-tree-'))
  const run = (sources: Readonly<Record<string, string>>): Record<string, string> => {
    for (const [path, text] of Object.entries(sources)) {
      const file = join(root, path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
      writeFileSync(join(root, path.split('/')[0]!, 'package.json'), JSON.stringify({ name: `@pyreon/${path.split('/')[0]}` }))
    }
    const options: ts.CompilerOptions = { noEmit: true, strict: true, skipLibCheck: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, paths: { '@pyreon/*': [join(root, '*/index.ts')] }, types: [] }
    const program = ts.createProgram(Object.keys(sources).map((p) => join(root, p)), options, createCompilerHost(options, true))
    const files = Object.keys(sources).map((p) => program.getSourceFile(join(root, p))!)
    const isExport = (d: ts.Declaration): boolean => !d.getSourceFile().fileName.includes('/tests/')
    const out = renameNames({ ts, program, files, changes: NAME_CHANGES, link: true, mayLink: () => true, isExport, assume: () => assume })

    return { ...sources, ...Object.fromEntries(out.files.map((f) => [f.fileName.slice(root.length + 1), f.next])) }
  }
  try {
    const next = run(tree)
    expect(run(next), 'a second run changes nothing').toEqual(next)

    return next
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

describe('one-name-per-concept in the repository of the packages', () => {
  it('renames a method where a class declares it, and its uses', () => {
    const out = renamed({
      'reactivity/index.ts': 'export class EffectScope {\n  stop(): void {}\n  other(): void {\n    this.stop()\n  }\n}\n',
      'store/index.ts': "import type { EffectScope } from '@pyreon/reactivity'\nexport const end = (s: EffectScope) => s.stop()\n",
    })
    expect(out['reactivity/index.ts']).toBe('export class EffectScope {\n  dispose(): void {}\n  other(): void {\n    this.dispose()\n  }\n}\n')
    expect(out['store/index.ts']).toContain('s.dispose()')
  })

  it('a type that moved leaves its package: the declaration, both kinds of export and the end of an import list', () => {
    const out = renamed({
      'core/index.ts': "export type ColorMode = 'light' | 'dark'\nexport type ColorModeInput = ColorMode | 'system'\n",
      'ui-core/mode.ts': "export type ThemeMode = 'light' | 'dark'\nexport type ThemeModeInput = ThemeMode | 'system'\nexport const useMode = (): ThemeMode => 'dark'\n",
      'ui-core/index.ts': "import { useMode, type ThemeMode, type ThemeModeInput } from './mode'\nexport type { ThemeMode, ThemeModeInput }\nexport { useMode }\n",
      'meta/index.ts': "export { useMode, type ThemeMode, type ThemeModeInput } from '@pyreon/ui-core'\n",
    })
    expect(out['ui-core/mode.ts']).toBe("import type { ColorMode } from '@pyreon/core'\nexport const useMode = (): ColorMode => 'dark'\n")
    expect(out['ui-core/index.ts']).toBe("import { useMode } from './mode'\nexport { useMode }\n")
    expect(out['meta/index.ts']).toBe("export { useMode } from '@pyreon/ui-core'\n")
  })

  it('a type of another package that is handed over gets the new name too', () => {
    const out = renamed({
      'http/index.ts': 'export interface RequestOptions { timeout?: number }\nexport declare function send(options: RequestOptions): void\n',
      'upload/index.ts': "import { send } from '@pyreon/http'\nexport interface Own { timeout: number }\nexport const start = (own: Own) => send(own)\nexport const wait = (own: Own) => own.timeout\n",
    })
    expect(out['http/index.ts']).toContain('timeoutMs?: number')
    expect(out['upload/index.ts']).toContain('interface Own { timeoutMs: number }')
    expect(out['upload/index.ts']).toContain('own.timeoutMs')
  })

  it('a page about one package: an untyped result is its result, and an option is not read from it', () => {
    const page = 'declare const camera: any\ndeclare const wake: any\nexport const all = [camera.isAvailable(), wake.active()]\n'
    const out = renamed({ 'hooks/page.ts': page }, '@pyreon/hooks')
    expect(out['hooks/page.ts']).toBe(page.replace('isAvailable', 'supported'))
    const list = 'declare const list: any\nexport const slow = list.stagger({ interval: 75 })\n'
    expect(renamed({ 'kinetic/page.ts': list }, '@pyreon/kinetic')['kinetic/page.ts']).toBe(list.replace('interval', 'intervalMs'))
  })

  it('an export that a package declares: the declaration, its uses in the file, and the importers', () => {
    const out = renamed({
      'zero/index.ts': 'export function toggleTheme(): void {}\nexport const twice = () => [toggleTheme(), toggleTheme()]\nexport const all = { toggleTheme }\n',
      'meta/index.ts': "import { toggleTheme } from '@pyreon/zero'\nexport const run = () => toggleTheme()\n",
    })
    expect(out['zero/index.ts']).toBe(
      'export function toggleColorMode(): void {}\nexport const twice = () => [toggleColorMode(), toggleColorMode()]\nexport const all = { toggleTheme: toggleColorMode }\n',
    )
    expect(out['meta/index.ts']).toBe("import { toggleColorMode } from '@pyreon/zero'\nexport const run = () => toggleColorMode()\n")
  })

  it('a name that a test of the package gives itself stays', () => {
    const own = "export const Theme = { id: 1 }\nexport const read = () => Theme.id\n"
    const reads = "import { Theme } from './own'\nexport const id = Theme.id\n"
    const out = renamed({ 'zero/index.ts': "export type Theme = 'light' | 'dark' | 'system'\n", 'zero/tests/own.ts': own, 'zero/tests/reads.ts': reads })
    expect(out['zero/tests/own.ts']).toBe(own)
    expect(out['zero/tests/reads.ts']).toBe(reads)
  })
})
