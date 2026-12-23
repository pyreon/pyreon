/**
 * `native-compiler-validators`: imports of the Swift and Kotlin validators move
 * from `@pyreon/native-compiler` to its `./validators` entry.
 */
import { describe, expect, it } from 'vitest'
import * as compiler from '@pyreon/native-compiler'
import * as validators from '@pyreon/native-compiler/validators'
import { CODEMODS, selectCodemods } from '../codemods'
import { nativeCompilerValidators, VALIDATOR_EXPORTS } from '../codemods/native-compiler-validators'

const run = (src: string, path = 'a.ts') => nativeCompilerValidators.transform(src, path)

describe('native-compiler-validators', () => {
  it('splits a mixed import and keeps the names that stay', () => {
    const out = run(`import { transform, validateSwiftWithStubs as vs, type ValidationResult } from '@pyreon/native-compiler'\n`)
    expect(out).toBe(
      `import { transform } from '@pyreon/native-compiler'\n` +
        `import { validateSwiftWithStubs as vs, type ValidationResult } from '@pyreon/native-compiler/validators'\n`,
    )
    expect(run(out as string)).toBeNull()
  })

  it('replaces a declaration that only named validators', () => {
    expect(run(`export { validateKotlin } from "@pyreon/native-compiler";\n`)).toBe(
      `export { validateKotlin } from "@pyreon/native-compiler/validators";\n`,
    )
  })

  it('leaves other entries, namespace imports and same-named local modules alone', () => {
    expect(run(`import { transform } from '@pyreon/native-compiler'\n`)).toBeNull()
    expect(run(`import * as nc from '@pyreon/native-compiler'\n`)).toBeNull()
    expect(run(`import { validateKotlin } from './validate'\n`)).toBeNull()
  })

  it('names every value the new entry exports, and none the main entry still has', () => {
    const values = Object.keys(validators)
    expect(values.length).toBeGreaterThan(0)
    expect(values.filter((n) => !VALIDATOR_EXPORTS.includes(n))).toEqual([])
    expect(VALIDATOR_EXPORTS.filter((n) => n in compiler)).toEqual([])
  })

  it('runs on the upgrade that crosses 0.60.0', () => {
    expect(CODEMODS).toContain(nativeCompilerValidators)
    expect(selectCodemods('0.59.1', '0.60.0').map((c) => c.id)).toContain('native-compiler-validators')
    expect(selectCodemods('0.60.0', '0.61.0').map((c) => c.id)).not.toContain('native-compiler-validators')
  })
})
