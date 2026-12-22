/**
 * `@pyreon/validate` speaks the stack's one issue shape (`FieldIssue`, owned by
 * `@pyreon/validation`): its thrown `ValidationError` is a field-issue carrier,
 * and its own issues flatten through the one flattener with `code` / `key` /
 * `params` intact, so a form or a server can translate them.
 */
import { fieldIssuesOf, toFieldIssues } from '@pyreon/validation/issues'
import { describe, expect, it } from 'vitest'
import { formatErrorsByPath, s, ValidationError } from '../index'

describe('validate × FieldIssue', () => {
  it('a thrown ValidationError carries FieldIssues — with key and params for translation', () => {
    let thrown: unknown
    try {
      s.object({ title: s.string().min(3) }).parseOrThrow({ title: 'x' })
    } catch (err) {
      thrown = err
    }
    expect(thrown).toBeInstanceOf(ValidationError)
    const issues = fieldIssuesOf(thrown)!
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
