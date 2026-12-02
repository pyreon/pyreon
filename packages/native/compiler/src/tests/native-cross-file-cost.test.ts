/**
 * What cross-file resolution costs a file that imports no app module.
 *
 * Reading `tsconfig` path aliases widened the hook-inlining gate from "has a relative import" to "has any import", so
 * EVERY file with an `import` (all of them) ran the inlining pass: two extra parses, and the nearest `tsconfig.json`
 * with its `extends` chain read and folded on each `transform` that made its own module index. A file whose imports
 * are all packages paid 1.6x main's compile (the CLI's `kotlin-symbol-resolution` matrix, a few hundred one-line
 * files, timed out under coverage on CI). The pass now runs only for a file that calls or declares a hook, or that is
 * on disk and spells an app import (relative, `@/` `~/` `#`, or a specifier a `paths` alias claims).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { freshDiskReader } from '../module-resolve'
import { transform } from './first-party-plugins'

const PRIMITIVES = ['Stack', 'Inline', 'Scroll', 'Text', 'Heading', 'Image', 'Icon', 'Button', 'Press', 'Link', 'Field', 'Select', 'Toggle', 'Modal']
const BODY = (i: number): string => `export function M${i}() { return <Button onPress={() => {}} size="lg"><Text weight="bold">x</Text></Button> }\n`
const IMPORTS = `import { signal } from '@pyreon/reactivity'\nimport { ${PRIMITIVES.join(', ')} } from '@pyreon/primitives'\n`

const dirs: string[] = []

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

/** An app directory with a `tsconfig.json` that `extends` another, as a real app's does. */
function appDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-cost-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { strict: true } }))
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: './tsconfig.base.json', compilerOptions: { baseUrl: '.', paths: { '@app/*': ['src/*'] } } }))

  return dir
}

/** A reader that records every path read through it. */
function countingReader(): { read: (p: string) => string | undefined; paths: string[] } {
  const disk = freshDiskReader()
  const paths: string[] = []

  return { read: (p) => (paths.push(p), disk(p)), paths }
}

describe('a file importing only packages pays nothing for cross-file resolution', () => {
  it('compiled from memory: reads no file but its own path, and emits what the import-free source emits', () => {
    const dir = appDir()
    const { read, paths } = countingReader()
    const moduleIndex = createModuleIndex({ readModule: read })
    const filename = join(dir, 'src', 'Matrix.tsx') // not written: compiled from memory, as an editor buffer or the CLI matrix
    const withImports = transform(IMPORTS + BODY(0), { target: 'kotlin', filename, moduleIndex })
    const without = transform(BODY(0), { target: 'kotlin', filename, moduleIndex })
    expect(withImports.code).toBe(without.code)
    // Before: `tsconfig.json`, `tsconfig.base.json` and the directories above were read for `@pyreon/primitives`.
    expect([...new Set(paths)]).toEqual([filename])
  })

  it('on disk: a build reads the governing configs per build, not per file', () => {
    const configReads = (count: number): number => {
      const dir = appDir()
      const { read, paths } = countingReader()
      const files = Array.from({ length: count }, (_, i) => join(dir, 'src', `M${i}.tsx`))
      files.forEach((f, i) => writeFileSync(f, IMPORTS + BODY(i)))
      const moduleIndex = createModuleIndex({ readModule: read, compiledModules: files })
      for (const [i, f] of files.entries()) transform(IMPORTS + BODY(i), { target: 'kotlin', filename: f, moduleIndex, compiledModules: files })

      return paths.filter((p) => /tsconfig(?:\.base)?\.json$/.test(p)).length
    }
    const one = configReads(1)
    expect(one).toBeGreaterThan(0)
    expect(configReads(8)).toBe(one)
  })

  it('costs about what the same source without its imports costs (relative bound, measured here)', () => {
    const dir = appDir()
    const n = 40
    const run = (withImports: boolean): number => {
      const t0 = performance.now()
      // Each call makes its own module index, as a lone `transform` does.
      for (let i = 0; i < n; i++) transform((withImports ? IMPORTS : '') + BODY(i), { target: 'kotlin', filename: join(dir, 'src', `M${i}.tsx`) })

      return performance.now() - t0
    }
    run(true)
    run(false)
    let base = Number.POSITIVE_INFINITY
    let imported = Number.POSITIVE_INFINITY
    // Interleaved best-of, so a load spike lands on both sides.
    for (let r = 0; r < 5; r++) {
      base = Math.min(base, run(false))
      imported = Math.min(imported, run(true))
    }
    // Before the fix: 1.6x to 2.7x (the inlining parses plus a config read per call). Now within noise of 1x.
    expect(imported).toBeLessThan(base * 1.35 + 5)
  }, 60_000)
})
