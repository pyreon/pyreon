/**
 * What every `pyreon` command loads: the files that the built `lib/index.js` imports before it runs anything. The entry
 * imports `doctor`, so a gate that imports the code of another command makes `pyreon --version` pay for it. Rolldown puts
 * that code in a chunk of its own, which is why this reads the built files and not the source.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { hasBuiltLib } from '@pyreon/test-utils/built-lib'
import { describe, expect, it } from 'vitest'

const PKG = resolve(__dirname, '..', '..')
const ENTRY = join(PKG, 'lib', 'index.js')
const built = hasBuiltLib(ENTRY, 'what the entry of the CLI loads')

const STATIC = /^(?:import|export)\s(?:[^'"]*\sfrom\s*)?['"](\.\/[^'"]+)['"]/gm
const LAZY = /\bimport\(\s*['"](\.\/[^'"]+)['"]\s*\)/g

/** The chunks that `from` reaches over the imports that `patterns` find. */
function reached(from: string, patterns: readonly RegExp[]): string[] {
  const chunks = new Set([from])
  for (const chunk of chunks) {
    const code = readFileSync(chunk, 'utf8')
    for (const pattern of patterns) for (const match of code.matchAll(pattern)) chunks.add(join(dirname(chunk), match[1]!))
  }

  return [...chunks]
}

/** The files of `src/` in these chunks, by their source maps. */
const sourcesOf = (chunks: readonly string[]): string[] =>
  chunks.flatMap((chunk) => (JSON.parse(readFileSync(`${chunk}.map`, 'utf8')) as { sources: string[] }).sources).map((source) => source.replace(/^.*\/src\//, ''))

/** What only `pyreon add` and `pyreon upgrade` need, and the install line that `pyreon doctor` prints. */
const INSTALLS = ['add.ts', 'package-manager.ts', 'project-version.ts']

describe.skipIf(!built)('the entry of the CLI', () => {
  it('does not load the code of `pyreon add` before a command asks for it', () => {
    const sources = sourcesOf(reached(ENTRY, [STATIC]))
    expect(sources).toEqual(expect.arrayContaining(['index.ts', 'doctor/gates/native-audit.ts']))
    expect(sources.filter((source) => INSTALLS.includes(source))).toEqual([])
  })

  it('finds it, and every other chunk, once a command does', () => {
    expect(sourcesOf(reached(ENTRY, [STATIC, LAZY]))).toEqual(expect.arrayContaining(INSTALLS))
  })
})
