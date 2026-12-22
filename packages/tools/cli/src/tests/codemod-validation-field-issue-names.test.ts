/**
 * `validation-field-issue-names`: `ValidationError` (type, from validation /
 * form) → `FieldError`; `ValidationIssue` / `SchemaIssue` → `FieldIssue`.
 * `@pyreon/validate`'s `ValidationError` CLASS is a different thing and stays.
 */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { validationFieldIssueNames } from '../codemods/validation-field-issue-names'

const run = (src: string, path = 'a.ts') => validationFieldIssueNames.transform(src, path)

describe('validation-field-issue-names', () => {
  it('renames the imports and every reference to them (fixture before/after), idempotently', () => {
    const before = `import type { ValidateFn, ValidationError } from '@pyreon/form'
import { type ValidationIssue, zodSchema } from '@pyreon/validation'

export const check: ValidateFn<string> = (v): ValidationError => (v ? undefined : 'Required')
export function first(issues: ValidationIssue[]): ValidationError {
  const meta = { ValidationError: 1 }
  return issues[0]?.message ?? String(meta.ValidationError)
}
export const adapter = zodSchema
`
    const after = `import type { ValidateFn, FieldError } from '@pyreon/form'
import { type FieldIssue, zodSchema } from '@pyreon/validation'

export const check: ValidateFn<string> = (v): FieldError => (v ? undefined : 'Required')
export function first(issues: FieldIssue[]): FieldError {
  const meta = { ValidationError: 1 }
  return issues[0]?.message ?? String(meta.ValidationError)
}
export const adapter = zodSchema
`
    expect(run(before)).toBe(after)
    expect(run(after)).toBeNull()
  })

  it("leaves @pyreon/validate's ValidationError class alone", () => {
    const src = `import { ValidationError } from '@pyreon/validate'\nif (e instanceof ValidationError) report(e)\n`
    expect(run(src)).toBeNull()
  })

  it('keeps an alias local name and only rewrites the imported name', () => {
    expect(run(`import type { ValidationError as VE } from '@pyreon/validation'\nlet e: VE\n`)).toBe(
      `import type { FieldError as VE } from '@pyreon/validation'\nlet e: VE\n`,
    )
  })

  it('merges two old names that become one (ValidationIssue + SchemaIssue → FieldIssue)', () => {
    expect(run(`import type { ValidationIssue, SchemaIssue } from '@pyreon/validation'\nlet a: ValidationIssue, b: SchemaIssue\n`)).toBe(
      `import type { FieldIssue } from '@pyreon/validation'\nlet a: FieldIssue, b: FieldIssue\n`,
    )
  })

  it('aliases instead of colliding with a FieldError the file already imports', () => {
    expect(
      run(`import type { FieldError } from './local'\nimport type { ValidationError } from '@pyreon/form'\nlet a: FieldError, b: ValidationError\n`),
    ).toBe(`import type { FieldError } from './local'\nimport type { FieldError as ValidationError } from '@pyreon/form'\nlet a: FieldError, b: ValidationError\n`)
  })

  it('renames re-exports and the store / meta names', () => {
    expect(run(`export type { SchemaIssue } from '@pyreon/store'\n`)).toBe(`export type { FieldIssue } from '@pyreon/store'\n`)
    expect(run(`import type { ValidationIssue } from '@pyreon/meta'\nlet i: ValidationIssue\n`)).toBe(
      `import type { FieldIssue } from '@pyreon/meta'\nlet i: FieldIssue\n`,
    )
  })

  it('is registered and selected for an upgrade across 0.60.0', () => {
    expect(CODEMODS).toContain(validationFieldIssueNames)
    expect(selectCodemods('0.59.0', '0.60.0').map((c) => c.id)).toContain('validation-field-issue-names')
    expect(selectCodemods('0.60.0', '0.61.0').map((c) => c.id)).not.toContain('validation-field-issue-names')
  })
})
