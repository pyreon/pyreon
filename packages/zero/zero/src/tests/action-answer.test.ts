/**
 * What an answer may say about a posted secret, and what finding out costs.
 *
 * `collectSecrets` reads every name of a post once per parent; `withoutSecrets`
 * and `quoteTest` compare by value. Before, the names were read again along
 * every path: a 100 KB body with one long key cost 5 seconds.
 *
 * Bisect: read the name from the whole path instead of `parent.key`, or take
 * the length limit out of `looksLikeSecret`, and the work tests fail; compare
 * `data` by key instead of by value and the "under a key of its own" cases fail.
 */
import { h } from '@pyreon/core'
import { fieldIssuesOf } from '@pyreon/validation/issues'
import { type } from 'arktype'
import * as v from 'valibot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { withoutSecrets } from '../action-answer'
import { collectSecrets, quoteTest } from '../action-secrets'
import { fail, useSubmission } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _resetActions } from '../internal'

const read = vi.hoisted(() => ({ names: 0, characters: 0 }))

vi.mock('../secret-names', async (original) => {
  const real = await original<typeof import('../secret-names')>()

  return {
    ...real,
    looksLikeSecret: (name: string) => {
      read.names++
      read.characters += name.length

      return real.looksLikeSecret(name)
    },
  }
})

const SECRET = 'Hunter2Secret77'

beforeEach(() => {
  read.names = 0
  read.characters = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => _resetActions())

/** What the browser gets from an action that fails with `answer(form)`. */
async function answerOf(answer: (form: FormData) => unknown, options: { secrets?: string[]; name?: string } = {}) {
  const { secrets = ['password'], name = 'password' } = options
  const action = _defineActionWithId('act_answer', ({ formData }) => fail(422, answer(formData!)), { secrets })
  const res = await createServer({ routes: [{ path: '/', component: () => null }] })(
    new Request(`http://localhost/_zero/actions/${action.actionId}`, {
      method: 'POST',
      body: new URLSearchParams({ email: 'me', [name]: SECRET }),
      headers: { origin: 'http://localhost', 'x-zero-action': '1' },
    }),
  )
  const text = await res.text()
  expect(text).not.toContain(SECRET)

  return (JSON.parse(text) as { data: unknown }).data
}

const values = (form: FormData) => Object.fromEntries(form)

describe('the answer has no posted secret', () => {
  const Zod = z.object({ password: z.string().regex(/^\d+$/, 'Digits only') })
  const Valibot = v.object({ password: v.pipe(v.string(), v.regex(/^\d+$/, 'Digits only')) })
  const Ark = type({ password: /^\d+$/ })
  it.each<[string, (form: FormData) => readonly unknown[]]>([
    ['zod with reportInput', (form) => Zod.safeParse(values(form), { reportInput: true }).error!.issues],
    ['valibot', (form) => v.safeParse(Valibot, values(form)).issues!],
    ['arktype', (form) => [...(Ark(values(form)) as InstanceType<typeof type.errors>)]],
  ])('raw issues of %s: only what the browser reads', async (_name, raw) => {
    const { issues } = (await answerOf((form) => ({ issues: raw(form) }))) as { issues: Record<string, unknown>[] }
    expect(issues).toHaveLength(1)
    // As the library's own types say: a list, of valibot's parts only the key.
    expect(issues[0]!.path).toEqual([_name === 'valibot' ? { key: 'password' } : 'password'])
    for (const key of Object.keys(issues[0]!)) expect(['path', 'message', 'code', 'key', 'params']).toContain(key)
    // The same list where nobody looks for issues.
    await answerOf((form) => ({ result: { errors: raw(form) } }))
  })

  it("the page's code can read the path the way the handler gave it, also without JavaScript", async () => {
    const action = _defineActionWithId('act_answer', ({ formData, json }) => fail(422, { issues: Zod.safeParse(formData ? values(formData) : json).error!.issues }))
    const Page = () => {
      const result = useSubmission(action).result() as { issues: { path: (string | number)[]; message: string }[] } | undefined

      return h('p', null, result?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`))
    }
    const res = await createServer({ routes: [{ path: '/', component: Page }] })(
      new Request('http://localhost/?_action=act_answer', { method: 'POST', body: new URLSearchParams({ password: SECRET }), headers: { origin: 'http://localhost' } }),
    )
    expect(res.status).toBe(422)
    expect(await res.text()).toContain('password: Digits only')
    // The form's own reader takes a list too.
    expect(fieldIssuesOf(await action({ password: SECRET } as never))).toMatchObject([{ path: 'password', message: 'Digits only' }])
  })

  it('a JSON body the handler changes: the value that was sent still counts', async () => {
    const change = (how: (json: Record<string, unknown>) => void) =>
      _defineActionWithId(`act_change_${Math.random()}`, ({ json }) => {
        const body = json as Record<string, unknown>
        const typed = body.password
        how(body)

        return fail(422, { typed, ok: 1 })
      })
    for (const how of [(json: Record<string, unknown>) => delete json.password, (json: Record<string, unknown>) => (json.password = 'a hash')]) {
      const failure = (await change(how)({ password: SECRET } as never)) as unknown as { data: unknown }
      expect(failure.data).toEqual({ ok: 1 })
    }
  })

  class Login {
    constructor(
      public email: string,
      public password: unknown,
    ) {}
  }
  class Hidden {
    #typed: unknown

    constructor(typed: unknown) {
      this.#typed = typed
    }

    toJSON() {
      return { typed: this.#typed, ok: true }
    }
  }
  it.each<[string, (form: FormData) => unknown, unknown]>([
    ['the entries of the form', (form) => ({ values: [...form] }), { values: [['email', 'me'], ['password']] }],
    ['a class instance', (form) => ({ values: new Login('me', form.get('password')) }), { values: { email: 'me' } }],
    ['a class instance in a list in one', (form) => [new Login('me', [{ a: new Login('b', form.get('password')) }])], [{ email: 'me', password: [{ a: { email: 'b' } }] }]],
    ['toJSON()', (form) => ({ values: new Hidden(form.get('password')) }), { values: { ok: true } }],
    ['a text that quotes it', (form) => ({ error: `"${form.get('password')}" is weak`, id: 7 }), { error: 'Invalid value', id: 7 }],
    ['a text with it in JSON', (form) => ({ error: JSON.stringify(values(form)) }), { error: 'Invalid value' }],
    ['a key of its own', (form) => ({ received: form.get('password'), hint: 'x' }), { hint: 'x' }],
    ['a list under its key', (form) => ({ password: ['x', form.get('password')] }), { password: ['x'] }],
    ['the data itself', (form) => form.get('password'), undefined],
    ['taken out of the form before', (form) => {
      const all = values(form)
      form.delete('password')

      return all
    }, { email: 'me' }],
  ])('%s', async (_name, answer, expected) => {
    expect(await answerOf(answer)).toEqual(expected)
    // The same without a declaration: the name says it.
    expect(await answerOf(answer, { secrets: [] })).toEqual(expected)
  })

  it('a posted text under a key that reads like a secret is left out, however short and wherever it was typed', async () => {
    const clean = (data: unknown, fields: Record<string, string>) => withoutSecrets(data, collectSecrets([], Object.entries(fields))).data
    expect(clean({ pin: '12', count: '12' }, { pin: '12' })).toEqual({ count: '12' })
    expect(clean({ login: { password: 'typed' }, nick: 'typed' }, { nick: 'typed' })).toEqual({ login: {}, nick: 'typed' })
    expect(clean({ errors: { password: 'Too short' } }, { password: 'typed' })).toEqual({ errors: { password: 'Too short' } })
  })

  it('a typed word is no part of a longer one, and the rest of the page keeps its words', async () => {
    const secrets = collectSecrets([], Object.entries({ password: 'test' }))
    const data = { a: 'the latest news', b: 'Test', c: 12, d: null, e: true, f: new Date(0), g: new Map() }
    expect(withoutSecrets(data, secrets).data).toBe(data)
    expect(withoutSecrets({ a: 'was test.' }, secrets).data).toEqual({ a: 'Invalid value' })
    // The word itself is the value.
    expect(withoutSecrets({ a: 'test', b: 1 }, secrets).data).toEqual({ b: 1 })
  })

  it('a short declared secret only counts under its own key', () => {
    const clean = (data: unknown, fields: Record<string, string>, declared: string[]) => withoutSecrets(data, collectSecrets(declared, Object.entries(fields))).data
    const data = { step: 1, pages: ['1', '2'], error: 'Step 1 failed' }
    expect(clean(data, { digit: '1' }, ['digit'])).toBe(data)
    expect(clean({ ...data, values: { digit: 1, other: '1' } }, { digit: '1' }, ['digit'])).toEqual({ ...data, values: { other: '1' } })
    expect(clean({ digits: 1, 'my[digit]': ['1', '2'] }, { 'my.digit': '1' }, ['my.digit'])).toEqual({ digits: 1, 'my[digit]': ['2'] })
    expect(clean({ a: '1234' }, { digit: '1234' }, ['digit'])).toEqual({})
  })

  it('says so when objects of a class were copied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const said = () => warn.mock.calls.flat().filter((m) => String(m).includes('private #field'))
    await answerOf((form) => ({ rows: [{ typed: form.get('password') }] }))
    _resetActions()
    expect(said()).toEqual([])
    await answerOf((form) => ({ user: new Login('me', form.get('password')) }))
    expect(said()).toHaveLength(1)
  })

  it('a value that contains itself, and one nested deeper than the stack', () => {
    const secrets = collectSecrets(['a'], [['a', SECRET]])
    const own: Record<string, unknown> = { a: SECRET, class: new Login('x', SECRET) }
    own.self = [own]
    const { data } = withoutSecrets(own, secrets) as { data: { self: unknown[]; class: Login } }
    expect(data.self[0]).toBe(data)
    expect(data.class).toBeInstanceOf(Login)
    expect('password' in data.class).toBe(false)
    let deep: unknown = SECRET
    for (let i = 0; i < 100_000; i++) deep = { b: deep }
    let inner = withoutSecrets(deep, secrets).data as Record<string, unknown>
    while (inner.b !== undefined) inner = inner.b as Record<string, unknown>
    expect(inner).toEqual({})
  })
})

describe('what is compared', () => {
  const quotes = (secrets: string[], fields: Record<string, string>, text: string, key?: string) => quoteTest(collectSecrets(secrets, Object.entries(fields)))(text, key)

  it('a secret known only by its name counts from four characters on, a declared one also in an issue about itself', () => {
    expect(quotes([], { pin: '12' }, 'At least 12 characters')).toBe(false)
    expect(quotes(['pin'], { pin: '12' }, 'At least 12 characters')).toBe(false)
    expect(quotes(['pin'], { pin: '12' }, 'was 12', 'pin')).toBe(true)
    expect(quotes([], { pin: '12' }, 'was 12', 'pin')).toBe(false)
    expect(quotes([], { pin: '1234' }, 'was 1234')).toBe(true)
  })

  it('past a number of comparisons every message counts as a quote', () => {
    const test = quoteTest(collectSecrets([], [['password', SECRET]]))
    const long = '.'.repeat(4000)
    expect(test(long)).toBe(false)
    expect(Array.from({ length: 1000 }, () => test(long)).at(-1)).toBe(true)
  })

  it('a long secret needs a longer piece', () => {
    const phrase = 'correct horse battery staple'
    expect(quotes(['password'], { password: phrase }, 'The staples are correctly placed')).toBe(false)
    expect(quotes(['password'], { password: phrase }, 'was "correct horse b…"')).toBe(true)
    expect(quotes(['password'], { password: 'staple7' }, 'The staples')).toBe(true)
  })
})

describe('the work grows with the post, not with the length of a path in it', () => {
  const N = 50_000
  const BODIES: [string, object, number][] = [
    ['a long key over many', { ['k'.repeat(N)]: Object.fromEntries(Array.from({ length: 7000 }, (_, i) => [`a${i}`, 1])) }, 7001],
    ['a long key over a list', { ['k'.repeat(N)]: Array.from({ length: 25_000 }, () => 1) }, 1],
    ['a key of the longest length read, over many', { ['k'.repeat(190)]: Object.fromEntries(Array.from({ length: 7000 }, (_, i) => [`a${i}`, 1])) }, 7001],
    ['many keys', Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [`a${i}`, 1])), 10_000],
    ['many rows with the same keys', { rows: Array.from({ length: 5000 }, () => ({ name: 'a', pin: 'x' })) }, 3],
    ['many dots', { ['a.'.repeat(N)]: 1 }, 1],
  ]

  it.each(BODIES)('%s: a name is read once per parent, and in a bounded length', (_name, body, names) => {
    const size = JSON.stringify(body).length
    const secrets = collectSecrets(['iban'], Object.entries(body))
    expect(read.names).toBeLessThanOrEqual(names)
    expect(read.characters).toBeLessThanOrEqual(size + names * 200)
    withoutSecrets({ values: body }, secrets)
    expect(read.names).toBeLessThanOrEqual(2 * names + 1)
    expect(read.characters).toBeLessThanOrEqual(2 * (size + names * 200) + 20)
  })

  it('reads a value under a long path without following the path again', () => {
    let deep: unknown = 1
    for (let i = 0; i < 16_000; i++) deep = { a: deep }
    const secrets = collectSecrets([], Object.entries(deep as object))
    withoutSecrets(deep, secrets)
    expect(read.names).toBeLessThanOrEqual(4)
  })

  it('many secrets and a long answer: each character is looked at once', () => {
    const fields = Array.from({ length: 5000 }, (_, i): [string, string] => [`rows[${i}][password]`, `aaaa${i}`])
    const secrets = collectSecrets([], fields)
    const start = performance.now()
    withoutSecrets({ values: fields.map(([name]) => name), text: 'a'.repeat(200_000) }, secrets)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
