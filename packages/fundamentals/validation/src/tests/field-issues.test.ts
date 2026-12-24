/**
 * `FieldIssue` — the one issue shape of the stack, owned here — and its two
 * builders: `toFieldIssues` (in-process Standard Schema issues) and
 * `fieldIssuesOf` (the list of an explicit CARRIER — a `FIELD_ISSUES` method —
 * checked whole and bounded, since it may have crossed the network).
 *
 * `@pyreon/validation` ALONE: nothing here imports another Pyreon package
 * (`@pyreon/validate`'s carrier is covered in validate's own suite, which
 * depends on this package — not the reverse).
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import type { FieldError, FieldIssue, ParseResult } from '../index'
import { issuesToRecord, standardSchemaToValidator, zodSchema } from '../index'
import { libraryIssues } from '../utils'
import {
  FIELD_ISSUES,
  fieldIssuesOf,
  MAX_FIELD_ISSUES,
  MAX_ISSUE_MESSAGE,
  MAX_ISSUE_PATH_DEPTH,
  MAX_ISSUE_PATH_SEGMENT,
  toFieldIssues,
} from '../issues'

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

const KEY = Symbol.for('pyreon.fieldIssues')
const carrier = (list: unknown) => ({ [KEY]: () => list })

describe('fieldIssuesOf', () => {
  it('reads a FIELD_ISSUES carrier — the global symbol, so the carrier needs no import of this package', () => {
    expect(FIELD_ISSUES).toBe(KEY)
    class Carrier {
      [Symbol.for('pyreon.fieldIssues')](): unknown {
        return this.body.issues
      }

      body = { issues: [{ path: 'title', message: 'Taken' }] }
    }
    expect(fieldIssuesOf(new Carrier())).toEqual([{ path: 'title', message: 'Taken' }])
  })

  // Bisect: reading a value's own `issues` (the structural rule of the first
  // push) makes every line below answer the issues instead of undefined.
  it('only a carrier counts: a zod error, a plain `{ issues }` object and an HTTP-shaped error are data', () => {
    const issues = [{ path: 'title', message: 'Taken' }]
    const zr = z.object({ email: z.string().email() }).safeParse({ email: 'no' })
    expect(fieldIssuesOf(zr.error)).toBeUndefined()
    expect(fieldIssuesOf({ issues })).toBeUndefined()
    expect(fieldIssuesOf({ status: 422, body: { issues } })).toBeUndefined()
    expect(fieldIssuesOf({ status: 404, body: { issues } })).toBeUndefined()
  })

  it('answers undefined for anything that carries no valid list', () => {
    for (const value of [undefined, null, 'x', 42, new Error('boom'), {}, carrier('no'), carrier([]), carrier(undefined), { [KEY]: 'not a method' }]) {
      expect(fieldIssuesOf(value)).toBeUndefined()
    }
  })

  it('one entry that is not an issue rejects the whole list (never a partial list)', () => {
    expect(fieldIssuesOf(carrier([{ path: 'a', message: 'ok' }, { nope: 1 }]))).toBeUndefined()
    expect(fieldIssuesOf(carrier([{ path: 'a', message: { injected: true } }]))).toBeUndefined()
  })

  it('carries nothing but the five primitive fields out of an untrusted body', () => {
    const body = JSON.parse(
      '[{"path":"__proto__","message":"m","code":{"x":1},"params":{"__proto__":{"polluted":true},"ok":"y"},"extra":"z"}]',
    ) as unknown
    const [issue] = fieldIssuesOf(carrier(body))!
    expect(issue).toEqual({ path: '__proto__', message: 'm', params: { ok: 'y' } })
    expect(Object.keys(issue!)).toEqual(['path', 'message', 'params'])
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
  })
})

// Each bound has its own test: at the limit the list is accepted, one past it
// the whole list is rejected. Bisect: remove a bound's check and its test fails.
describe('fieldIssuesOf bounds (a list that crossed the network)', () => {
  const ok = (path: unknown = 'a', message = 'm') => ({ path, message })

  it(`MAX_FIELD_ISSUES (${MAX_FIELD_ISSUES}) issues`, () => {
    expect(fieldIssuesOf(carrier(Array.from({ length: MAX_FIELD_ISSUES }, () => ok())))).toHaveLength(MAX_FIELD_ISSUES)
    expect(fieldIssuesOf(carrier(Array.from({ length: MAX_FIELD_ISSUES + 1 }, () => ok())))).toBeUndefined()
  })

  it(`MAX_ISSUE_PATH_DEPTH (${MAX_ISSUE_PATH_DEPTH}) segments, as a string path and as an array path`, () => {
    const segs = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`)
    expect(fieldIssuesOf(carrier([ok(segs(MAX_ISSUE_PATH_DEPTH).join('.'))]))).toHaveLength(1)
    expect(fieldIssuesOf(carrier([ok(segs(MAX_ISSUE_PATH_DEPTH + 1).join('.'))]))).toBeUndefined()
    expect(fieldIssuesOf(carrier([ok(segs(MAX_ISSUE_PATH_DEPTH))]))).toHaveLength(1)
    expect(fieldIssuesOf(carrier([ok(segs(MAX_ISSUE_PATH_DEPTH + 1))]))).toBeUndefined()
  })

  it(`MAX_ISSUE_PATH_SEGMENT (${MAX_ISSUE_PATH_SEGMENT}) characters per segment`, () => {
    const seg = (n: number) => 'x'.repeat(n)
    expect(fieldIssuesOf(carrier([ok(`a.${seg(MAX_ISSUE_PATH_SEGMENT)}`)]))).toHaveLength(1)
    expect(fieldIssuesOf(carrier([ok(`a.${seg(MAX_ISSUE_PATH_SEGMENT + 1)}`)]))).toBeUndefined()
    expect(fieldIssuesOf(carrier([ok(['a', seg(MAX_ISSUE_PATH_SEGMENT + 1)])]))).toBeUndefined()
  })

  it(`MAX_ISSUE_MESSAGE (${MAX_ISSUE_MESSAGE}) characters`, () => {
    expect(fieldIssuesOf(carrier([ok('a', 'm'.repeat(MAX_ISSUE_MESSAGE))]))).toHaveLength(1)
    expect(fieldIssuesOf(carrier([ok('a', 'm'.repeat(MAX_ISSUE_MESSAGE + 1))]))).toBeUndefined()
  })

  it('toFieldIssues (in-process schema issues) applies no bound', () => {
    expect(toFieldIssues([{ message: 'm'.repeat(MAX_ISSUE_MESSAGE + 1), path: ['a'] }])).toHaveLength(1)
  })
})

describe('issuesToRecord: issues → record', () => {
  it('keys a FieldIssue by its string path and a Standard Schema issue through flattenIssuePath; first wins', () => {
    const record = issuesToRecord([
      { path: 'a.b', message: 'one' },
      { path: [{ key: 'a' }, 'b'], message: 'two' },
      { path: ['c', 0], message: 'three' },
      { message: 'root' },
    ])
    expect({ ...record }).toEqual({ 'a.b': 'one', 'c.0': 'three', '': 'root' })
  })

  it('standardSchemaToValidator goes through it', () => {
    const validate = standardSchemaToValidator<{ email: string }>(z.object({ email: z.string().email() }))
    expect({ ...(validate({ email: 'no' }) as object) }).toEqual({ email: expect.any(String) })
  })
})

describe('the two issue mappings agree', () => {
  // `libraryIssues` (lean, in every adapter) and `toFieldIssues` (the
  // `/issues` subpath) are separate on purpose; on the same issue they must
  // give the same path, message and code.
  it('same path, message and code for every path form, symbol keys included', () => {
    const sym = Symbol('meta')
    const input = [
      { message: 'whole form' },
      { message: 'empty path', path: [] },
      { message: 'keys', path: ['address', 'city'], code: 'too_small' },
      { message: 'segments', path: [{ key: 'items' }, { key: 0 }, 'qty'] },
      { message: 'symbol', path: ['tags', sym, { key: sym }] },
      { message: 'non-string code', path: ['a'], code: 7 },
    ]
    const lean = libraryIssues(input)
    const full = toFieldIssues(input).map(({ path, message, code }) => (code === undefined ? { path, message } : { path, message, code }))
    expect(full).toEqual(lean)
    expect(lean.map((i) => i.path)).toEqual(['', '', 'address.city', 'items.0.qty', 'tags.Symbol(meta).Symbol(meta)', 'a'])
  })

  it('a symbol key cannot arrive through a carrier', () => {
    const carrier = { [FIELD_ISSUES]: () => [{ path: [Symbol('x')], message: 'm' }] }
    expect(fieldIssuesOf(carrier)).toBeUndefined()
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
