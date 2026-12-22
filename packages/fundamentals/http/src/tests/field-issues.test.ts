/**
 * `@pyreon/http` and the stack's one issue shape (`FieldIssue`, owned by
 * `@pyreon/validation`).
 *
 *  - ALONE: a 4xx `ClientError` implements the field-issue protocol through
 *    the global `Symbol.for('pyreon.fieldIssues')` key — the core imports
 *    nothing for it (its peer `@pyreon/validation` stays optional).
 *  - WITH validation: `fieldIssuesOf(err)` turns a 422 body `{ issues }` into
 *    validated `FieldIssue`s; a 5xx or an issue-less body carries none.
 *  - The response-schema formatter reads an adapter's dot-string issue path.
 */
import { fieldIssuesOf, zodSchema } from '@pyreon/validation'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createHttp } from '../client'
import { ClientError } from '../errors'
import { mock } from '../mock'
import { standardSchema } from '../schema'

const failing = (status: number, json: unknown) =>
  createHttp({ use: [mock([{ method: 'POST', path: '/posts', status, json }])] })
    .post('/posts', { json: { title: 'x' } })
    .json()
    .catch((err: unknown) => err)

describe('http alone: ClientError carries the raw issues of its body', () => {
  it('answers the body issues through the global protocol key, without importing @pyreon/validation', async () => {
    const err = await failing(422, { issues: [{ path: 'title', message: 'Too short' }] })
    expect(err).toBeInstanceOf(ClientError)
    const read = (err as Record<symbol, () => unknown>)[Symbol.for('pyreon.fieldIssues')]!
    expect(read.call(err)).toEqual([{ path: 'title', message: 'Too short' }])
  })

  it('answers undefined for a body that is not an object', async () => {
    const err = await failing(400, 'Bad Request')
    expect((err as Record<symbol, () => unknown>)[Symbol.for('pyreon.fieldIssues')]!.call(err)).toBeUndefined()
  })
})

describe('http × validation: fieldIssuesOf(err)', () => {
  it('reads a 422 body `{ issues }` as FieldIssues, validating every entry', async () => {
    const err = await failing(422, {
      error: 'Invalid input',
      issues: [
        { path: 'title', message: 'Too short', code: 'too_small', key: 'validate.string.min', params: { min: 3 } },
        { path: 'body', message: { injected: true } },
      ],
    })
    expect(fieldIssuesOf(err)).toEqual([
      { path: 'title', message: 'Too short', code: 'too_small', key: 'validate.string.min', params: { min: 3 } },
    ])
  })

  it('a 5xx carries no field issues, even with an `issues` body', async () => {
    const err = await failing(500, { issues: [{ path: 'title', message: 'x' }] })
    expect(fieldIssuesOf(err)).toBeUndefined()
  })
})

describe('response validation through a @pyreon/validation adapter', () => {
  // Bisect: with `issuePath` mapping over `issue.path` as an array (the code
  // before this change), the adapter's dot-string path threw
  // "issue.path.map is not a function" and that TypeError became the error's
  // cause — the message never named the failing field.
  it('names the failing field (the adapter path is already a dot-string)', async () => {
    const api = createHttp({ use: [mock([{ path: '/user', json: { address: { city: 1 } } }])], schema: standardSchema })
    const err = (await api
      .get('/user')
      .json(zodSchema(z.object({ address: z.object({ city: z.string() }) })))
      .catch((e: unknown) => e)) as Error & { cause?: unknown }
    expect(err.name).toBe('ResponseValidationError')
    expect(String((err.cause as Error | undefined)?.message ?? err.message)).toContain('address.city: ')
  })
})
