/**
 * `@pyreon/validate` speaks the stack's one issue shape (`FieldIssue`, owned by
 * `@pyreon/validation`): its issues convert through `toFieldIssues` with
 * `code` / `key` / `params` intact, so a form or a server can translate them.
 *
 * Its thrown `ValidationError` is NOT a field-issue carrier: a `parseOrThrow`
 * that failed on response data must not land on a form's fields, so
 * `fieldIssuesOf` answers `undefined` and the app converts explicitly.
 */
import { flattenIssuePath } from '@pyreon/validation'
import { fieldIssuesOf, toFieldIssues } from '@pyreon/validation/issues'
import { describe, expect, it } from 'vitest'
import { joinIssuePath } from '../core/issue'
import { formatErrorsByPath, s, ValidationError } from '../index'

function thrownBy(run: () => unknown): unknown {
  try {
    run()
  } catch (err) {
    return err
  }

  return undefined
}

describe('validate × FieldIssue', () => {
  it('a thrown ValidationError is not a carrier; its issues convert explicitly with key and params', () => {
    const thrown = thrownBy(() => s.object({ title: s.string().min(3) }).parseOrThrow({ title: 'x' }))
    expect(thrown).toBeInstanceOf(ValidationError)
    expect(fieldIssuesOf(thrown)).toBeUndefined()
    const issues = toFieldIssues((thrown as ValidationError).issues)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ path: 'title', code: 'too_small', key: 'validate.string.too-short', params: { min: 3 } })
  })

  it('nested paths flatten the same way in the class message, formatErrorsByPath and toFieldIssues', () => {
    const schema = s.object({ address: s.object({ city: s.string().min(2) }) })
    const result = schema['~standard'].validate({ address: { city: 'x' } }) as { issues: readonly never[] }
    expect(toFieldIssues(result.issues)[0]!.path).toBe('address.city')
    expect(Object.keys(formatErrorsByPath(result.issues))).toEqual(['address.city'])
    expect(() => schema.parseOrThrow({ address: { city: 'x' } })).toThrow(/^\[Pyreon\] address\.city: /)
  })
})

describe('the issue path format: validate keeps its own join, locked to validation', () => {
  it('joinIssuePath equals flattenIssuePath for every path shape', () => {
    const sym = Symbol('k')
    const paths: Array<ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined> = [
      undefined,
      [],
      ['a'],
      ['address', 'city'],
      ['items', 0, 'qty'],
      [{ key: 'address' }, { key: 'city' }],
      [{ key: 'items' }, 3, { key: 'name' }],
      ['', 'x', ''],
      ['a.b', 'c'],
      [sym, 1],
      [{ key: sym }],
      ['__proto__', 'polluted'],
    ]
    for (const path of paths) expect(joinIssuePath(path)).toBe(flattenIssuePath(path))
  })

  it('the main entry imports @pyreon/validation for types only (the compile-time native-plugin subpath aside)', async () => {
    const { readFileSync, readdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    const root = join(import.meta.dirname, '..')
    const runtimeImport = /^(?:import|export)\s+(?!type\b)[^;]*from\s+'@pyreon\/validation(\/[^']*)?'/m
    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'tests' || entry.name === 'native-plugin' || entry.name === 'native-plugin.ts') continue
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.tsx?$/.test(entry.name) && runtimeImport.test(readFileSync(full, 'utf8'))) offenders.push(full)
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })
})
