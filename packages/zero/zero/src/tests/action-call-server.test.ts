/**
 * #5136, server half: an action called directly on the server (a loader, an
 * SSR render, a script) ends the way its declared type says, row for row with
 * the browser callers in `action-call-matrix.test.ts`.
 */
import { getRedirectInfo } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { isActionFailure } from '../actions'
import { _defineActionWithId, _resetActions } from '../internal'
import { handlerCases } from './action-call-cases'
import type { HandlerCase } from './action-call-cases'

afterEach(() => {
  _resetActions()
  vi.restoreAllMocks()
})

function define(c: HandlerCase, id: string) {
  return c.schema
    ? _defineActionWithId(id, c.schema, (input: unknown, ctx: ActionContext) => c.handler(input, ctx))
    : _defineActionWithId(id, (ctx: ActionContext) => c.handler(ctx.json, ctx))
}

describe('a direct action call on the server', () => {
  it.each(handlerCases.map((c, i) => [c.name, c, i] as const))('%s', async (_name, c, i) => {
    const call = define(c, `action_server_${i}`)
    const settled = await call(c.input).then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    )
    const expected = c.expected
    switch (expected.kind) {
      case 'value':
        expect(settled).toEqual({ ok: true, value: expected.value })
        break
      case 'failure':
        expect(settled.ok).toBe(true)
        if (!settled.ok) break
        expect(isActionFailure(settled.value)).toBe(true)
        expect(settled.value).toMatchObject({ status: expected.status, data: expected.data })
        break
      case 'redirect':
        // On the server a redirect propagates, so the loader or render that
        // made the call redirects the request.
        expect(settled.ok).toBe(false)
        if (settled.ok) break
        expect(getRedirectInfo(settled.error)?.url).toBe(expected.to)
        break
      case 'reject':
        expect(settled.ok).toBe(false)
        if (settled.ok) break
        expect(String((settled.error as Error).message)).toMatch(expected.message)
        break
    }
  })
})
