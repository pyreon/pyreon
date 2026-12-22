/**
 * `@pyreon/http` ALONE answers the field-issue protocol: `@pyreon/validation`
 * is made unresolvable for this file (importing it throws), and a `ClientError`
 * still returns its 400 / 422 body's raw `issues` under the global protocol key.
 */
import { describe, expect, it, vi } from 'vitest'
import { createHttp } from '../client'
import { ClientError } from '../errors'
import { mock } from '../mock'

vi.mock('@pyreon/validation', () => {
  throw new Error('@pyreon/http must not import @pyreon/validation')
})

vi.mock('@pyreon/validation/issues', () => {
  throw new Error('@pyreon/http must not import @pyreon/validation/issues')
})

const KEY = Symbol.for('pyreon.fieldIssues')
const raw = [{ path: 'title', message: 'Too short' }]
type Carrier = ClientError & { [KEY]: () => unknown }

const failing = (status: number, json: unknown): Promise<Carrier> =>
  createHttp({ use: [mock([{ method: 'POST', path: '/posts', status, json }])] })
    .post('/posts', { json: { title: 'x' } })
    .json()
    .then(
      () => {
        throw new Error('expected the request to fail')
      },
      (err: unknown) => err as Carrier,
    )

describe('http alone: ClientError implements the field-issue protocol', () => {
  it('a 422 / 400 `{ issues }` body answers its raw list; other statuses answer nothing', async () => {
    const err = await failing(422, { issues: raw })
    expect(err).toBeInstanceOf(ClientError)
    expect(err[KEY]()).toEqual(raw)
    expect((await failing(400, { issues: raw }))[KEY]()).toEqual(raw)
    expect((await failing(404, { issues: raw }))[KEY]()).toBeUndefined()
    expect((await failing(422, null))[KEY]()).toBeUndefined()
  })
})
