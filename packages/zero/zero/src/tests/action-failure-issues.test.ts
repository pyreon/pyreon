// @vitest-environment happy-dom
/**
 * An `ActionFailure` carries its `data.issues` through the stack's field-issue
 * protocol (`Symbol.for('pyreon.fieldIssues')`), so `fieldIssuesOf` reads
 * them without glue. Both builders: `fail()` on the server and the client's
 * direct call answered by a 4xx. (Bisect: drop the protocol method from
 * `failure()` and the first two tests fail with `undefined`.)
 */
import { fieldIssuesOf } from '@pyreon/validation/issues'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { actionAnswerResponse } from '../action-wire'
import { fail, isActionFailure } from '../actions'
import { _actionStub } from '../internal'

const issues = [
  { path: 'email', message: 'Already registered', code: 'taken' },
  { path: '', message: 'Try again later' },
]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ActionFailure is a field-issue carrier', () => {
  it('fail(422, { issues }) answers its issues; a failure without issues answers none', () => {
    expect(fieldIssuesOf(fail(422, { error: 'Invalid input', issues }))).toEqual(issues)
    expect(fieldIssuesOf(fail(409, { error: 'Conflict' }))).toBeUndefined()
    expect(fieldIssuesOf(fail(400, 'plain string'))).toBeUndefined()
  })

  it('the client direct call answered by a 422 returns a failure that carries the issues', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => actionAnswerResponse({ kind: 'data', status: 422, data: { error: 'Invalid input', issues } }, 422)),
    )
    const result = await _actionStub('action_issue_carrier')({ email: 'a@b.c' })
    expect(isActionFailure(result)).toBe(true)
    expect(fieldIssuesOf(result)).toEqual(issues)
  })

  it('the protocol key is not part of the JSON a failure serializes to', () => {
    expect(JSON.parse(JSON.stringify(fail(422, { issues })))).toEqual({ status: 422, data: { issues } })
  })
})
