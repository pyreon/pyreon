/**
 * `ctx.invalidate(...)`, server half: what a framework caller's answer
 * carries, for every way an action can end, and which keys are skipped. The
 * browser half (a real query client) is `action-invalidate.test.tsx` in
 * `@pyreon/query`; the order against redirects and loaders is in
 * `action-call-matrix.test.ts`.
 */
import { redirect } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { fail } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'

const server = createServer({ routes: [{ path: '/', component: () => null }, { path: '*', component: () => null }], config: { mode: 'ssr' } })

const post = (id: string, enhanced = true): Promise<Response> =>
  server(
    new Request(`http://localhost/_zero/actions/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(enhanced ? { 'X-Zero-Action': '1' } : {}) },
      body: '{}',
    }),
  )

let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  _resetActions()
  vi.restoreAllMocks()
})

describe('the answer to a framework caller', () => {
  it.each([
    ['a value', () => ({ ok: true }), { kind: 'data', status: 200, data: { ok: true } }],
    ['fail()', () => fail(409, 'taken'), { kind: 'data', status: 409, data: 'taken' }],
    ['a redirect', () => redirect('/posts'), { kind: 'redirect', to: '/posts' }], // `redirect()` throws
    [
      'a redirect the handler caught and returned',
      () => {
        try {
          return redirect('/posts')
        } catch (caught) {
          return caught
        }
      },
      { kind: 'redirect', to: '/posts' },
    ],
    [
      'an error after the write',
      () => {
        throw new Error('mail server down')
      },
      { kind: 'error', message: 'mail server down' },
    ],
  ])('%s carries the keys', async (_name, end, outcome) => {
    _defineActionWithId('action_ends', async (ctx: ActionContext) => {
      ctx.invalidate(['posts'], ['post', 7, { full: true }])
      await Promise.resolve()
      ctx.invalidate(['posts'])

      return end()
    })
    expect(await (await post('action_ends')).json()).toEqual({
      ...outcome,
      invalidate: [['posts'], ['post', 7, { full: true }]],
    })
  })

  it('an action that names no key adds nothing to the answer', async () => {
    _defineActionWithId('action_plain', () => ({ ok: true }))
    expect(await (await post('action_plain')).text()).toBe('{"kind":"data","status":200,"data":{"ok":true}}')
  })

  it('a plain client (no action header) gets the handler\'s value alone', async () => {
    _defineActionWithId('action_api', (ctx: ActionContext) => {
      ctx.invalidate(['posts'])

      return { ok: true }
    })
    const res = await post('action_api', false)
    expect(await res.text()).toBe('{"ok":true}')
  })

  it('two runs at once: each answer carries its own keys', async () => {
    _defineActionWithId('action_each', async (ctx: ActionContext) => {
      const user = ctx.headers.get('x-user')
      ctx.invalidate(['cart', user])
      await new Promise((r) => setTimeout(r, user === 'a' ? 15 : 1))

      return user
    })
    const as = (user: string) =>
      server(
        new Request('http://localhost/_zero/actions/action_each', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Zero-Action': '1', 'x-user': user },
          body: '{}',
        }),
      ).then((r) => r.json())
    const [a, b] = await Promise.all([as('a'), as('b')])
    expect([a.invalidate, b.invalidate]).toEqual([[['cart', 'a']], [['cart', 'b']]])
  })

  it('a call after the action answered is too late: reported, never sent with another answer', async () => {
    let late: () => void = () => {}
    _defineActionWithId('action_late', (ctx: ActionContext) => {
      late = () => ctx.invalidate(['posts'])
    })
    expect(await (await post('action_late')).json()).not.toHaveProperty('invalidate')
    late()
    expect(String(error.mock.calls.at(-1)?.[0])).toContain('after the action had answered')
    expect(await (await post('action_late')).json()).not.toHaveProperty('invalidate')
  })
})

describe('a key the browser would not receive as written', () => {
  class Money {
    amount = 1
  }
  const loop: unknown[] = ['posts']
  loop.push(loop)

  it.each([
    ['no key', [], 'without a query key'],
    ['a bare string', ['posts'], '"posts" is not a query key'],
    ['the TanStack filter object', [{ queryKey: ['posts'] }], 'an object is not a query key'],
    ['a Date', [['posts', new Date(0)]], 'holds a Date'],
    ['undefined in the key', [['posts', undefined]], 'holds undefined'],
    ['undefined in an array inside it', [['posts', { tags: [undefined] }]], 'holds undefined'],
    ['NaN', [['posts', Number.NaN]], 'holds NaN'],
    ['a BigInt', [['post', 1n]], 'holds a bigint'],
    ['a function', [['posts', () => 1]], 'holds a function'],
    ['a class instance', [['price', new Money()]], 'holds a Money'],
    ['a key that contains itself', [loop], 'skipped a key'],
  ])('%s is reported and skipped; the write stands and the other keys are sent', async (_name, keys, message) => {
    const written: string[] = []
    // On the endpoint and in a direct call on the server alike.
    const action = _defineActionWithId('action_bad_key', (ctx: ActionContext) => {
      written.push('row')
      ctx.invalidate(...(keys as (readonly unknown[])[]))
      ctx.invalidate(['stats'])

      return 'saved'
    })
    expect(await action()).toBe('saved')
    expect(await (await post('action_bad_key')).json()).toEqual({
      kind: 'data',
      status: 200,
      data: 'saved',
      invalidate: [['stats']],
    })
    expect(written).toEqual(['row', 'row'])
    expect(error).toHaveBeenCalledTimes(2)
    for (const [line] of error.mock.calls) {
      expect(line).toMatch(/^\[Pyreon\] ctx\.invalidate\(\)/)
      expect(line).toContain(message)
    }
  })

  it('good keys next to a bad one in the same call are sent', async () => {
    _defineActionWithId('action_mixed', (ctx: ActionContext) => ctx.invalidate(['posts'], [new Date(0)], ['stats']))
    expect((await (await post('action_mixed')).json()).invalidate).toEqual([['posts'], ['stats']])
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('an object field that is undefined is absent, as in the query\'s own key hash', async () => {
    _defineActionWithId('action_filter', (ctx: ActionContext) => ctx.invalidate(['posts', { tag: undefined, page: 2 }]))
    expect((await (await post('action_filter')).json()).invalidate).toEqual([['posts', { page: 2 }]])
    expect(error).not.toHaveBeenCalled()
  })

  it('what the action changes in a key after naming it is not sent', async () => {
    _defineActionWithId('action_mutates', (ctx: ActionContext) => {
      const filter: Record<string, unknown> = { page: 2 }
      ctx.invalidate(['posts', filter])
      filter.self = filter
    })
    expect(await (await post('action_mutates')).json()).toEqual({
      kind: 'data',
      status: 200,
      invalidate: [['posts', { page: 2 }]],
    })
  })
})
