import type { MiddlewareContext } from '@pyreon/server'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { _defineActionWithId, _resetActions, resolveActionOptions } from '../internal'
import {
  type ActionInputError,
  createActionMiddleware,
  defineAction,
  type StandardSchemaV1,
} from '../actions'
import { transformServerActions } from '../actions-transform'
import { createFormActionMiddleware } from '../form-actions-server'

// `defineAction(schema, handler)` — Standard Schema input validation before
// the handler runs (Astro actions `input`, TanStack Start `.validator`,
// SvelteKit remote functions). Before it, every handler parsed `ctx.json` /
// `ctx.formData` by hand.

/** A hand-rolled Standard Schema: `{ title: non-empty string, n: numeric string → number }`. */
const postSchema: StandardSchemaV1<{ title: string; n: string }, { title: string; n: number }> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate(value) {
      const v = (value ?? {}) as Record<string, unknown>
      const issues: StandardSchemaV1.Issue[] = []
      if (typeof v.title !== 'string' || v.title === '') issues.push({ message: 'Title is required', path: ['title'] })
      const n = Number(v.n)
      if (!Number.isFinite(n)) issues.push({ message: 'Not a number', path: [{ key: 'n' }] })
      return issues.length ? { issues } : { value: { title: v.title as string, n } }
    },
  },
}

/** arktype's shape: the schema is a FUNCTION carrying `~standard`. */
const fnSchema = Object.assign(() => undefined, {
  '~standard': {
    version: 1 as const,
    vendor: 'fn',
    validate: async (value: unknown) =>
      typeof value === 'string' ? { value: value.toUpperCase() } : { issues: [{ message: 'Expected a string' }] },
  },
})

function jsonCtx(id: string, body: unknown): MiddlewareContext {
  const url = `http://h/_zero/actions/${id}`
  const req = new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { req, url: new URL(url), path: '/', locals: {}, headers: new Headers() }
}

afterEach(() => _resetActions())

describe('defineAction(schema, handler)', () => {
  it('passes the parsed OUTPUT to the handler through the JSON endpoint', async () => {
    const handler = vi.fn(async (input: { title: string; n: number }) => ({ saved: input }))
    _defineActionWithId('action_ok', postSchema, handler)
    const res = (await createActionMiddleware()(jsonCtx('action_ok', { title: 'Hi', n: '3' }))) as Response
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ saved: { title: 'Hi', n: 3 } })
    expect(handler.mock.calls[0]![1].request).toBeInstanceOf(Request)
  })

  it('answers 422 with FieldIssues and never runs the handler on invalid input', async () => {
    const handler = vi.fn()
    _defineActionWithId('action_bad', postSchema, handler)
    const res = (await createActionMiddleware()(jsonCtx('action_bad', { title: '', n: 'x' }))) as Response
    expect(res.status).toBe(422)
    const body = (await res.json()) as ActionInputError
    expect(body).toEqual({
      error: 'Invalid input',
      issues: [
        { message: 'Title is required', path: 'title' },
        { message: 'Not a number', path: 'n' },
      ],
    })
    expect(handler).not.toHaveBeenCalled()
  })

  it('issues are FieldIssues: code / key / primitive params travel, so a page can route and translate them', async () => {
    const coded: StandardSchemaV1<unknown, unknown> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => ({
          issues: [
            { message: 'Too short', path: ['title'], code: 'too_small', key: 'validate.string.min', params: { min: 3, list: ['x'] } },
          ] as StandardSchemaV1.Issue[],
        }),
      },
    }
    _defineActionWithId('action_coded', coded, vi.fn())
    const res = (await createActionMiddleware()(jsonCtx('action_coded', { title: 'ab' }))) as Response
    expect(((await res.json()) as ActionInputError).issues).toEqual([
      { path: 'title', message: 'Too short', code: 'too_small', key: 'validate.string.min', params: { min: 3 } },
    ])
  })

  // Bisect: building `issues` with every param the schema set (no
  // `withDeclaredParams`) sends `actual`, the trimmed / case-changed value and
  // the password length back, and the expectations below fail.
  it('sends only schema-declared params: never the input, a transformed input or a length of it (JSON and form post)', async () => {
    const leaky: StandardSchemaV1<unknown, unknown> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: (value) => {
          const v = value as { password: string; invite: string }
          return {
            issues: [
              { message: 'Too short', path: ['password'], code: 'too_small', params: { min: 12, actual: v.password.length } },
              { message: 'Wrong', path: ['invite'], code: 'invalid_literal', params: { expected: 'open-sesame', actual: v.invite.trim().toUpperCase() } },
              { message: 'Bad', path: ['invite'], params: { received: v.invite, input: v.invite, value: v.invite, hint: 'x' } },
            ] as StandardSchemaV1.Issue[],
          }
        },
      },
    }
    _defineActionWithId('action_secret', leaky, vi.fn())
    const viaJson = (await createActionMiddleware()(jsonCtx('action_secret', { password: 'hunter2', invite: ' secret-invite ' }))) as Response
    const jsonText = await viaJson.text()
    expect(jsonText).not.toMatch(/hunter2|secret-invite|SECRET-INVITE|"actual"|"received"|"input"|"value"|"hint"/)
    expect((JSON.parse(jsonText) as ActionInputError).issues.map((i) => i.params)).toEqual([
      { min: 12 },
      { expected: 'open-sesame' },
      undefined,
    ])

    const mw = createFormActionMiddleware({ routes: [], render: async () => new Response('page'), options: resolveActionOptions(), base: '' })
    const fd = new FormData()
    fd.append('password', 'hunter2')
    fd.append('invite', ' secret-invite ')
    const url = 'http://h/p?_action=action_secret'
    const req = new Request(url, { method: 'POST', headers: { 'X-Zero-Action': '1' }, body: fd })
    const viaForm = await ((await mw({ req, url: new URL(url), path: '/p', locals: {}, headers: new Headers() })) as Response).text()
    expect(viaForm).not.toMatch(/hunter2|secret-invite|SECRET-INVITE|"actual"/)
  })

  // Bisect: ignoring `publicParams` (always `withDeclaredParams`) drops `hint`.
  it('a custom check marked publicParams: true sends all its params; unmarked, only declared ones', async () => {
    const custom: StandardSchemaV1<unknown, unknown> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => ({
          issues: [
            { message: 'Taken', path: ['email'], code: 'custom', params: { hint: 'try another' }, publicParams: true },
            { message: 'Taken', path: ['email'], code: 'custom', params: { hint: 'secret' } },
          ] as StandardSchemaV1.Issue[],
        }),
      },
    }
    _defineActionWithId('action_custom', custom, vi.fn())
    const body = (await ((await createActionMiddleware()(jsonCtx('action_custom', {}))) as Response).json()) as ActionInputError
    expect(body.issues.map((i) => i.params)).toEqual([{ hint: 'try another' }, undefined])
  })

  it('validates a no-JS / enhanced FORM post (fields as an object) and exposes fields to the page', async () => {
    _defineActionWithId('action_form', postSchema, async (input) => input)
    const mw = createFormActionMiddleware({
      routes: [],
      render: async () => new Response('page'),
      options: resolveActionOptions(),
      base: '',
    })
    const post = (fields: Record<string, string>) => {
      const fd = new FormData()
      for (const [k, v] of Object.entries(fields)) fd.append(k, v)
      const url = 'http://h/p?_action=action_form'
      const req = new Request(url, { method: 'POST', headers: { 'X-Zero-Action': '1', Origin: 'http://h' }, body: fd })
      return mw({ req, url: new URL(url), path: '/p', locals: {}, headers: new Headers() }) as Promise<Response>
    }
    const bad = await post({ title: '', n: '1' })
    expect(await bad.json()).toMatchObject({
      kind: 'data',
      status: 422,
      data: { issues: [{ path: 'title', message: 'Title is required' }] },
    })
    const good = await post({ title: 'T', n: '7' })
    expect(await good.json()).toMatchObject({ kind: 'data', status: 200, data: { title: 'T', n: 7 } })
  })

  it('accepts a function-shaped schema (arktype) and an async validate', async () => {
    _defineActionWithId('action_fn', fnSchema, async (input: string) => `got ${input}`)
    const ok = (await createActionMiddleware()(jsonCtx('action_fn', 'abc'))) as Response
    expect(await ok.json()).toBe('got ABC')
    const bad = (await createActionMiddleware()(jsonCtx('action_fn', 1))) as Response
    expect(bad.status).toBe(422)
    expect(((await bad.json()) as ActionInputError).issues).toEqual([{ path: '', message: 'Expected a string' }])
  })

  it('a repeated form field becomes an array', async () => {
    const seen: unknown[] = []
    const tags: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 't', validate: (v) => (seen.push(v), { value: v }) },
    }
    _defineActionWithId('action_tags', tags, async () => 'ok')
    const fd = new FormData()
    fd.append('tag', 'a')
    fd.append('tag', 'b')
    fd.append('one', 'x')
    const url = 'http://h/_zero/actions/action_tags'
    const req = new Request(url, { method: 'POST', headers: { Origin: 'http://h' }, body: fd })
    await createActionMiddleware()({ req, url: new URL(url), path: '/', locals: {}, headers: new Headers() })
    expect({ ...(seen[0] as object) }).toEqual({ tag: ['a', 'b'], one: 'x' })
  })

  it('reads the form in one pass: names in order, every value of a repeated name, any name', async () => {
    const seen: unknown[] = []
    const any: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 't', validate: (v) => (seen.push(v), { value: v }) },
    }
    _defineActionWithId('action_one_pass', any, async () => 'ok')
    const fd = new FormData()
    for (const [name, value] of [
      ['b', '1'],
      ['a', '2'],
      ['b', ''],
      ['__proto__', 'x'],
      ['b', '3'],
      ['', 'no name'],
    ] as const) {
      fd.append(name, value)
    }
    const url = 'http://h/_zero/actions/action_one_pass'
    const req = new Request(url, { method: 'POST', headers: { Origin: 'http://h' }, body: fd })
    const getAll = vi.spyOn(FormData.prototype, 'getAll')

    try {
      await createActionMiddleware()({ req, url: new URL(url), path: '/', locals: {}, headers: new Headers() })
      expect(getAll).not.toHaveBeenCalled()
    } finally {
      getAll.mockRestore()
    }
    expect(Object.entries(seen[0] as object)).toEqual([
      ['b', ['1', '', '3']],
      ['a', '2'],
      ['__proto__', 'x'],
      ['', 'no name'],
    ])
  })

  it('a server-side direct call validates too and returns the failure instead of running the handler', async () => {
    const handler = vi.fn(async () => 'ran')
    const action = defineAction(postSchema, handler)
    const out = await action({ title: '', n: '1' })
    expect(out).toMatchObject({ status: 422, data: { issues: [{ path: 'title', message: 'Title is required' }] } })
    expect(handler).not.toHaveBeenCalled()
    expect(await action({ title: 'ok', n: '1' })).toBe('ran')
  })

  it('types: handler input is the schema OUTPUT, the callable takes the schema INPUT', () => {
    const action = defineAction(postSchema, async (input) => {
      expectTypeOf(input).toEqualTypeOf<{ title: string; n: number }>()
      return input.n
    })
    expectTypeOf(action).parameter(0).toEqualTypeOf<{ title: string; n: string } | undefined>()
  })

  it('throws a [Pyreon] error when the handler is missing or the first argument is neither', () => {
    expect(() => _defineActionWithId('a1', postSchema)).toThrow(/handler is missing/)
    expect(() => _defineActionWithId('a2', {} as never)).toThrow(/must be a handler function or a Standard Schema/)
  })
})

describe('transform — the two-argument form', () => {
  const SRC = `import { defineAction } from '@pyreon/zero/actions'
import { schema } from './schema'
import { db } from './db'
export const save = defineAction(schema, async (input) => db.save(input))
`
  it('SERVER keeps schema + handler after the injected id', () => {
    const out = transformServerActions(SRC, 'a.ts', 'src/a.ts', true)!
    expect(out).toMatch(/_defineActionWithId as \w+/)
    expect(out).toMatch(/\w+\("[^"]+", schema, async \(input\) => db\.save\(input\)\)/)
  })
  it('CLIENT drops both, and the schema + db imports with them', () => {
    const out = transformServerActions(SRC, 'a.ts', 'src/a.ts', false)!
    expect(out).not.toContain('schema')
    expect(out).not.toContain('./db')
  })
})
