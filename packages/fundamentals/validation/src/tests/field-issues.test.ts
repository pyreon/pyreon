/**
 * `FieldIssue` — the one issue shape of the stack, owned here — and its two
 * builders: `toFieldIssues` (the one flattener of Standard Schema issues) and
 * `fieldIssuesOf` (the structural reader of a value that carries issues: a
 * thrown `@pyreon/validate` `ValidationError`, a zod error, an HTTP 4xx body).
 *
 * `@pyreon/validation` ALONE: nothing here imports another Pyreon package
 * (`@pyreon/validate`'s carrier is covered in validate's own suite, which
 * depends on this package — not the reverse).
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import type { FieldError, FieldIssue, ParseResult } from '../index'
import { zodSchema } from '../index'
import { FIELD_ISSUES, fieldIssuesOf, toFieldIssues } from '../issues'

describe('toFieldIssues', () => {
  it('flattens every path form to one dot-string and keeps code / key / primitive params', () => {
    expect(
      toFieldIssues([
        { message: 'a', path: ['address', 'city'] },
        { message: 'b', path: [{ key: 'items' }, { key: 0 }, 'qty'] },
        { message: 'c' },
        { message: 'd', path: [] },
        { message: 'e', path: ['n'], code: 'too_small', key: 'validate.number.min', params: { min: 3, inclusive: true, label: null } } as never,
      ]),
    ).toEqual([
      { path: 'address.city', message: 'a' },
      { path: 'items.0.qty', message: 'b' },
      { path: '', message: 'c' },
      { path: '', message: 'd' },
      { path: 'n', message: 'e', code: 'too_small', key: 'validate.number.min', params: { min: 3, inclusive: true, label: null } },
    ])
  })

  it('drops non-primitive params (an issue is plain JSON) and entries that are not issues', () => {
    const out = toFieldIssues([
      { message: 'kept', path: ['a'], params: { allowed: ['x', 'y'], nested: { deep: 1 }, nan: Number.NaN, n: 2 } } as never,
      { message: 42, path: ['b'] } as never,
      { message: 'bad path', path: [{ nope: 1 }] } as never,
      null as never,
    ])
    expect(out).toEqual([{ path: 'a', message: 'kept', params: { n: 2 } }])
  })

  it('is what a real schema library produces through the adapters (code included)', () => {
    const adapter = zodSchema(z.object({ title: z.string().min(3) }))
    const result = adapter.parse!({ title: 'x' }) as ParseResult<{ title: string }>
    expect(result.ok).toBe(false)
    const issue = (result as { ok: false; issues: FieldIssue[] }).issues[0]!
    expect(issue.path).toBe('title')
    expect(issue.code).toBe('too_small')
  })
})

describe('fieldIssuesOf', () => {
  it('reads a zod error and a plain `{ issues }` body (a server 422)', () => {
    const zr = z.object({ email: z.string().email() }).safeParse({ email: 'no' })
    expect(fieldIssuesOf(zr.error)?.[0]).toMatchObject({ path: 'email', code: 'invalid_format' })
    expect(fieldIssuesOf({ issues: [{ path: 'title', message: 'Taken' }] })).toEqual([{ path: 'title', message: 'Taken' }])
  })

  it('reads a FIELD_ISSUES carrier — the global symbol, so the carrier needs no import of this package', () => {
    expect(FIELD_ISSUES).toBe(Symbol.for('pyreon.fieldIssues'))
    class Carrier {
      [Symbol.for('pyreon.fieldIssues')](): unknown {
        return this.body.issues
      }

      body = { issues: [{ path: 'title', message: 'Taken' }] }
    }
    expect(fieldIssuesOf(new Carrier())).toEqual([{ path: 'title', message: 'Taken' }])
  })

  it('reads the body of a 4xx HTTP error structurally; a 5xx or a non-numeric status carries none', () => {
    const issues = [{ path: 'title', message: 'Taken' }]
    expect(fieldIssuesOf({ status: 422, body: { issues } })).toEqual(issues)
    expect(fieldIssuesOf({ status: 400, body: { issues } })).toEqual(issues)
    expect(fieldIssuesOf({ status: 500, body: { issues } })).toBeUndefined()
    expect(fieldIssuesOf({ status: '422', body: { issues } })).toBeUndefined()
    expect(fieldIssuesOf({ status: 422, body: 'Unprocessable' })).toBeUndefined()
  })

  it('answers undefined for anything that carries no valid issue', () => {
    for (const value of [undefined, null, 'x', 42, new Error('boom'), {}, { issues: 'no' }, { issues: [] }, { issues: [{ nope: 1 }] }]) {
      expect(fieldIssuesOf(value)).toBeUndefined()
    }
  })

  it('carries nothing but the five primitive fields out of an untrusted body', () => {
    const body = JSON.parse(
      '{"issues":[{"path":"__proto__","message":"m","code":{"x":1},"params":{"__proto__":{"polluted":true},"ok":"y"},"extra":"z"}]}',
    ) as unknown
    const [issue] = fieldIssuesOf(body)!
    expect(issue).toEqual({ path: '__proto__', message: 'm', params: { ok: 'y' } })
    expect(Object.keys(issue!)).toEqual(['path', 'message', 'params'])
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
  })
})

describe('types', () => {
  it('FieldError is the per-field message; FieldIssue fields are read-only', () => {
    expectTypeOf<FieldError>().toEqualTypeOf<string | undefined>()
    expectTypeOf<FieldIssue['path']>().toEqualTypeOf<string>()
    const issue: FieldIssue = { path: 'a', message: 'b' }
    // @ts-expect-error — a FieldIssue is read-only
    issue.path = 'c'
  })
})
