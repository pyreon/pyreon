/**
 * Echo after a failed no-JS form post, end to end through `createServer`:
 * `formEcho(form, useSubmission(action))` (`@pyreon/form/echo`) and the
 * action's declared secrets (`defineAction(…, { secrets })`).
 *
 * The contract under test:
 *  - only fields bound through the formEcho binder get their posted value back,
 *    and never a file;
 *  - the values of declared secrets are dropped before the page renders, so no
 *    binding, second form, late component or re-registered field reaches them;
 *  - the binder names a declared secret and leaves it empty; reading it with
 *    `useSubmission(action).echo` is `undefined`;
 *  - echoed values are escaped on every path (attribute, textarea text, select);
 *  - a field that reads like a secret is treated as a declared one;
 *  - a value written into a password field is in neither the field nor the
 *    template, whatever the field is called and in whichever language;
 *  - the hydration template carries only the echoed names, never the post;
 *  - the answer is `private, no-store`;
 *  - posted values over the cap are not kept;
 *  - concurrent posts never see each other's values.
 *
 * Bisect: (1) serialize the whole snapshot in `resultTemplate`, with `posted`
 * as a plain record, and the un-opted cases fail with the posted
 * values in the template; (2) set `no-store` instead of `private, no-store` and
 * the header assertion fails; (3) drop the `typeof value !== 'string'` skip in
 * `postedForEcho` and the file case fails; (4) drop its `isSecretField` skip
 * and the "dropped before the page renders" cases fail; (5) serialize `echo`
 * itself instead of `echoForPage(…)`, or enqueue the chunks as they come in
 * `withResult`, and the "password field" cases fail.
 */
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'
import { formMessage, setIssues } from '@pyreon/form/issues'
import { effect } from '@pyreon/reactivity'
import type { RouteRecord } from '@pyreon/router'
import { useRequestLocals } from '@pyreon/server'
import type { StandardSchemaV1 } from '@pyreon/validation'
import { fieldIssuesOf } from '@pyreon/validation/issues'
import * as v from 'valibot'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { _defineActionWithId, _resetActions } from '../internal'
import { fail, Form, useSubmission } from '../actions'
import { createServer } from '../entry-server'
import { collectSecrets, MESSAGE_COMPARE_LIMIT, quoteTest, SECRET_COMPARE_LIMIT, SECRET_FILE_LIMIT } from '../action-secrets'
import { coveringSecret, looksLikeSecret } from '../secret-names'
import { ECHO_LIMIT_BYTES, postedForEcho } from '../form-actions-server'

const secretQuoteTest = (secrets: string[], input: unknown) => quoteTest(collectSecrets(secrets, Object.entries(input as object)))

const XSS = `"><script>alert(1)</script></textarea><img src=x onerror=alert(1)>`

function makeAction() {
  return _defineActionWithId('action_echo_signup', async ({ formData }) => {
    const email = String(formData?.get('email') ?? '')
    return email === 'ok@example.com'
      ? { ok: true }
      : fail(422, { error: 'Invalid input', issues: [{ path: 'email', message: 'Taken' }] })
  }, { secrets: ['password', 'pin'] })
}

function routesFor(action: ReturnType<typeof makeAction>): RouteRecord[] {
  const Signup = () => {
    const sub = useSubmission(action)
    const form = useForm({
      initialValues: { email: '', bio: '', plan: 'free', age: 0 as number | undefined, password: '', pin: '', nick: '' },
      onSubmit: () => {},
    })
    const echoed = formEcho(form, sub)

    return h(
      'main',
      null,
      h(
        Form,
        { action },
        h('input', echoed('email')),
        h('textarea', echoed('bio')),
        h(
          'select',
          echoed('plan'),
          h('option', { value: 'free' }, 'Free'),
          h('option', { value: 'pro' }, 'Pro'),
        ),
        h('input', { type: 'number', ...echoed('age', { type: 'number' }) }),
        h('input', { type: 'password', ...echoed('password') }),
        h('input', form.register('pin')),
        h('input', form.register('nick')),
        h('input', { type: 'file', name: 'avatar' }),
      ),
    )
  }

  return [{ path: '/signup', component: Signup }]
}

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request('http://localhost/signup?_action=action_echo_signup', {
    method: 'POST',
    body,
    headers: { origin: 'http://localhost', ...headers },
  })

const urlencoded = (fields: Record<string, string>) =>
  post(new URLSearchParams(fields), { 'content-type': 'application/x-www-form-urlencoded' })

function templateOf(html: string): Record<string, unknown> {
  const m = /<template data-zero-action-result="action_echo_signup" data-value="([^"]*)"/.exec(html)
  if (!m) throw new Error('no action template in the page')
  const raw = m[1]!
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

  return JSON.parse(raw) as Record<string, unknown>
}

afterEach(() => {
  _resetActions()
})

describe('echo after a failed no-JS post', () => {
  it('echoes only opted-in fields, never a secret, an un-opted field or a file', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const res = await server(
      urlencoded({
        email: 'ada@example.com',
        bio: 'Hello there',
        plan: 'pro',
        age: '42',
        password: 'hunter2-secret',
        pin: '9911-secret',
        nick: 'nick-not-opted',
      }),
    )
    expect(res.status).toBe(422)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    const html = await res.text()
    expect(html).toMatch(/<input[^>]*name="email"[^>]*value="ada@example.com"|<input[^>]*value="ada@example.com"[^>]*name="email"/)
    expect(html).toMatch(/<textarea[^>]*>Hello there<\/textarea>/)
    expect(html).toMatch(/<option value="pro" selected>/)
    expect(html).toMatch(/value="42"/)
    expect(html).not.toContain('hunter2-secret')
    expect(html).not.toContain('9911-secret')
    expect(html).not.toContain('nick-not-opted')
  })

  it('the hydration template carries only the echoed names, never the whole post', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const html = await (
      await server(urlencoded({ email: 'ada@example.com', password: 'hunter2-secret', nick: 'nick-not-opted' }))
    ).text()
    const snap = templateOf(html)
    expect(snap.echo).toEqual({ email: 'ada@example.com' })
    expect(snap).not.toHaveProperty('posted')
    expect(snap.status).toBe(422)
  })

  it('escapes an echoed value in an attribute, in textarea text and in the template', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const html = await (await server(urlencoded({ email: XSS, bio: XSS, plan: XSS }))).text()
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('<img src=x')
    // The textarea's content cannot close the element early.
    expect(html.match(/<\/textarea>/g)).toHaveLength(1)
    // An unknown select value selects nothing (and renders nothing raw).
    expect(html).not.toMatch(/<option[^>]*selected/)
    expect(templateOf(html).echo).toEqual({ email: XSS, bio: XSS, plan: XSS })
  })

  it('never echoes a file, even in a multipart post', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const fd = new FormData()
    fd.append('email', 'ada@example.com')
    fd.append('avatar', new File(['file-body-secret'], 'a.txt', { type: 'text/plain' }))
    const html = await (await server(post(fd))).text()
    expect(html).not.toContain('file-body-secret')
    expect(html).not.toContain('a.txt')
    expect(templateOf(html).echo).toEqual({ email: 'ada@example.com' })
  })

  it('postedForEcho keeps strings only (first value per name) and nothing for an empty post', () => {
    const fd = new FormData()
    fd.append('email', 'a@b.c')
    fd.append('email', 'second')
    fd.append('avatar', new File(['x'], 'a.txt'))
    expect([...(postedForEcho(fd, []) ?? [])]).toEqual([['email', 'a@b.c']])
    expect(postedForEcho(new FormData(), [])).toBeUndefined()
    expect(postedForEcho(null, [])).toBeUndefined()
  })

  it('keeps no posted value past the size cap', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const big = 'x'.repeat(ECHO_LIMIT_BYTES)
    const html = await (await server(urlencoded({ bio: big, email: 'after-the-cap@example.com' }))).text()
    expect(html).not.toContain(big)
    expect(html).not.toContain('after-the-cap@example.com')
  })

  it('echoes nothing after a successful post or a plain GET', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const ok = await (await server(urlencoded({ email: 'ok@example.com', bio: 'kept-out' }))).text()
    expect(ok).not.toContain('kept-out')
    const get = await (await server(new Request('http://localhost/signup'))).text()
    expect(get).not.toContain('data-zero-action-result')
  })

  it('a field that streams in late is in the result: it is written after the last byte of the page', async () => {
    const action = makeAction()
    const Page = () => {
      const form = useForm({ initialValues: { email: '', bio: '' }, onSubmit: () => {} })
      const echoed = formEcho(form, useSubmission(action))
      const Late = async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))

        return h('input', echoed('bio'))
      }

      return h(
        Form,
        { action },
        h('input', echoed('email')),
        h(Suspense, { fallback: h('i', null, 'wait') }, h(Late as never, null)),
      )
    }
    const server = createServer({
      routes: [{ path: '/signup', component: Page }],
      config: { ssr: { mode: 'stream' } },
    })
    const html = await (await server(urlencoded({ email: 'ada@example.com', bio: 'late bio' }))).text()
    expect(html).toContain('wait')
    expect(templateOf(html).echo).toEqual({ email: 'ada@example.com', bio: 'late bio' })
  })

  it('one action in several rows: only the posted row gets its values and its error back', async () => {
    const action = _defineActionWithId('action_echo_signup', async ({ formData }) =>
      fail(422, { id: String(formData?.get('id')), error: 'Taken' }),
    )
    const Row = (props: { id: string }) => {
      const sub = useSubmission(action)
      const form = useForm({ initialValues: { email: `${props.id}@saved` }, onSubmit: () => {} })
      const echoed = formEcho(form, sub.echo('id') === props.id ? sub : undefined)

      return h(
        'li',
        null,
        h(Form, { action }, h('input', { type: 'hidden', name: 'id', value: props.id }), h('input', echoed('email'))),
        h('p', null, () => (sub.result()?.id === props.id ? sub.result()!.error : 'fine')),
      )
    }
    const Page = () => h('ul', null, h(Row, { id: 'a' }), h(Row, { id: 'b' }), h(Row, { id: 'c' }))
    const server = createServer({ routes: [{ path: '/signup', component: Page }] })
    const html = await (await server(urlencoded({ id: 'b', email: 'typed@b' }))).text()
    const rows = html.match(/<li>.*?<\/li>/gs)!
    expect(rows.map((row) => /value="([^"]*@[^"]*)"/.exec(row)![1])).toEqual(['a@saved', 'typed@b', 'c@saved'])
    expect(rows.map((row) => /<p>(.*?)<\/p>/.exec(row)![1])).toEqual(['fine', 'Taken', 'fine'])
  })

  it('concurrent failed posts each see only their own values', async () => {
    const server = createServer({ routes: routesFor(makeAction()) })
    const names = Array.from({ length: 12 }, (_, i) => `user${i}@example.com`)
    const pages = await Promise.all(names.map((email) => server(urlencoded({ email, bio: `bio-of-${email}` })).then((r) => r.text())))
    pages.forEach((html, i) => {
      const own = names[i]!
      expect(templateOf(html).echo).toEqual({ email: own, bio: `bio-of-${own}` })
      for (const other of names) if (other !== own) expect(html).not.toContain(other)
    })
  })
})

describe("the action's declared secrets", () => {
  const SECRET = 'hunter2-secret'
  const URL_OF = 'http://localhost/s'
  afterEach(() => {
    vi.restoreAllMocks()
  })

  type SecretForm = Record<string, string>
  const useSecretForm = (names: string[]) =>
    useForm<SecretForm>({ initialValues: Object.fromEntries(names.map((n) => [n, ''])), onSubmit: () => {} })

  /** GETs and then fails a no-JS post on a page showing `page(action)`; `secrets` are the action's. */
  async function visit(
    secrets: string[],
    page: (action: ReturnType<typeof makeAction>) => () => unknown,
    fields: Record<string, string>,
  ) {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const action = _defineActionWithId('act_secret', async () => fail(422, { error: 'no' }), { secrets })
    const server = createServer({ routes: [{ path: '/s', component: page(action as never) as never }] })
    const get = await server(new Request(URL_OF))
    const getHtml = await get.text()
    const loggedOnGet = [...logged.mock.calls, ...warned.mock.calls].flat().map(String).join('\n')
    const res = await server(
      new Request(`${URL_OF}?_action=act_secret`, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded' },
      }),
    )

    return { get, getHtml, loggedOnGet, html: await res.text(), status: res.status }
  }

  it('formEcho names it and leaves it empty, on the first page load and after a failed post', async () => {
    const seen = await visit(
      ['password'],
      (action) => () => {
        const echoed = formEcho(useSecretForm(['email', 'password']), useSubmission(action))

        return h(Form, { action }, h('input', echoed('email')), h('input', echoed('password')))
      },
      { email: 'ada@example.com', password: SECRET },
    )
    expect(seen.get.status).toBe(200)
    expect(seen.loggedOnGet).toBe('')
    expect(seen.status).toBe(422)
    expect(/<input[^>]*name="email"[^>]*>/.exec(seen.html)![0]).toContain('value="ada@example.com"')
    expect(/<input[^>]*name="password"[^>]*>/.exec(seen.html)![0]).toContain('value=""')
    expect(seen.html).not.toContain(SECRET)
  })

  it('reading it with useSubmission(action).echo is undefined, on the first page load and after a failed post', async () => {
    const page = (action: never) => () => h('p', { 'data-read': String(useSubmission(action).echo('password')) })
    const seen = await visit(['password'], page as never, { password: SECRET })
    expect(seen.getHtml).toContain('data-read="undefined"')
    expect(seen.loggedOnGet).toBe('')
    expect(seen.status).toBe(422)
    expect(seen.html).toContain('data-read="undefined"')
    expect(seen.html).not.toContain(SECRET)
  })

  // A declared secret stays out, wherever its field is bound.
  const boundary = (child: () => unknown) =>
    h(ErrorBoundary, { fallback: () => h('i', null, 'refused') }, h(child as never, {}))

  it.each([
    [
      'echoed in a child inside an ErrorBoundary',
      ['password'],
      'password',
      (action: never) => () => {
        const form = useSecretForm(['password'])
        const echoed = formEcho(form, useSubmission(action))

        return h(Form, { action }, boundary(() => h('input', echoed('password'))))
      },
    ],
    [
      'nested under a declared name',
      ['account'],
      'account.password',
      (action: never) => () => {
        const echoed = formEcho(useSecretForm(['account.password']), useSubmission(action))

        return h(Form, { action }, boundary(() => h('input', echoed('account.password'))))
      },
    ],
    [
      'bound by a second form on the same action',
      ['password'],
      'password',
      (action: never) => () => {
        const first = useSecretForm(['password'])
        const second = useSecretForm(['password'])
        const sub = useSubmission(action)

        return h(
          'main',
          null,
          h(Form, { action }, h('input', first.register('password'))),
          boundary(() => h('input', formEcho(second, sub)('password'))),
        )
      },
    ],
    [
      'on a field that was removed and registered again',
      ['password'],
      'password',
      (action: never) => () => {
        const form = useSecretForm(['password'])
        const echoed = formEcho(form, useSubmission(action))
        form.register('password')
        form.unregisterField('password')
        form.registerField('password', '')

        return h(Form, { action }, boundary(() => h('input', echoed('password'))))
      },
    ],
  ])('is not in the page when it is %s', async (_label, secrets, name, page) => {
    const seen = await visit(secrets, page as never, { [name]: SECRET })
    expect(seen.status).toBe(422)
    expect(seen.html).toContain(`name="${name}"`)
    expect(seen.html).not.toContain(SECRET)
  })

  it('is dropped before the page renders: no request state holds it', async () => {
    let state = ''
    const seen = await visit(
      ['password', 'account'],
      (action) => () => {
        state = JSON.stringify(useRequestLocals(), (_key, value: unknown) => (value instanceof Map ? [...value] : value))

        return h(Form, { action })
      },
      { email: 'ada@example.com', password: SECRET, 'account[password]': SECRET, 'account.pin': SECRET },
    )
    expect(seen.status).toBe(422)
    expect(state).toContain('ada@example.com')
    expect(state).not.toContain(SECRET)
  })

  it('a name covers itself and what is nested under it, in both spellings', () => {
    const secrets = ['account', 'login.password']
    for (const name of ['account', 'account.password', 'account[password]', 'account[0][pin]', 'account[', 'login[password]', 'login[0].password']) {
      expect(coveringSecret(secrets, name), name).toBeDefined()
    }
    for (const name of ['accountName', 'my.account', 'login', 'login.name', 'login.passwordHint', '']) {
      expect(coveringSecret(secrets, name), name).toBeUndefined()
    }
  })

  it('a declaration that could protect nothing is refused', () => {
    const declare = (secrets: unknown) => () => _defineActionWithId('act_bad', async () => 1, { secrets: secrets as string[] })
    for (const secrets of ['password', {}]) expect(declare(secrets)).toThrow('`secrets` must be an array of field names')
    for (const name of [
      '', ' ', 1, null, undefined, ' password', 'password ', 'account.', '.password', 'account..password', 'account. password',
      'account[password', 'account]', 'account[[password]]', 'account["password"]', 'members.*.password', '0', '[]', '[0]',
    ]) {
      expect(declare(['email', name]), String(name)).toThrow('in `secrets` is not a field name')
    }
  })

  // [declared, posted]: every pair is one field.
  it.each([
    ['members.password', 'members.0.password'],
    ['members.password', 'members[0][password]'],
    ['members[].password', 'members[12].password'],
    ['members[0][password]', 'members.7.password'],
    ['account[password]', 'account.password'],
    ['password[]', 'password'],
    ['password', 'password[]'],
    ['password', 'password[0]'],
  ])('declared %j protects a field posted as %j', async (declared, name) => {
    const seen = await visit(
      [declared],
      (action) => () => {
        const echoed = formEcho(useSecretForm([name]), useSubmission(action))

        return h(Form, { action }, boundary(() => h('input', echoed(name))))
      },
      { [name]: SECRET },
    )
    expect(seen.html).toContain(`name="${name}"`)
    expect(seen.html).not.toContain(SECRET)
  })

  it('declares them after a schema handler too', async () => {
    const schema = { '~standard': { version: 1, vendor: 't', validate: (value: unknown) => ({ value }) } } as const
    const action = _defineActionWithId('action_echo_signup', schema, async () => fail(422, {}), { secrets: ['account'] })
    const Page = () => h('p', { title: useSubmission(action).echo('account.password') }, useSubmission(action).echo('email'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = createServer({ routes: [{ path: '/signup', component: Page }] })
    const html = await (await server(urlencoded({ email: 'a@b.c', 'account.password': SECRET }))).text()
    expect(html).toContain('a@b.c')
    expect(html).not.toContain(SECRET)
  })

  /** Posts `fields` to an action with `schema`, over the no-JS path; the page and its issues. */
  async function rejected(schema: StandardSchemaV1, secrets: string[], fields: Record<string, string>) {
    const action = _defineActionWithId('action_echo_signup', schema, async () => fail(500, {}), { secrets })
    const Page = () => {
      const sub = useSubmission(action)

      return h('p', null, () => JSON.stringify(sub.result()))
    }
    const res = await createServer({ routes: [{ path: '/signup', component: Page }] })(urlencoded(fields))
    expect(res.status).toBe(422)
    const html = await res.text()

    return { html, issues: (templateOf(html).data as { issues: Record<string, unknown>[] }).issues }
  }

  it.each([
    ['valibot', v.object({ email: v.string(), tajne: v.pipe(v.string(), v.regex(/^\d{9}$/)) })],
    ['zod', z.object({ email: z.string(), tajne: z.string().regex(/^\d{9}$/, { error: (i) => `bad: ${String(i.input)}` }) })],
  ])("%s: the 422 says nothing of a rejected secret's value", async (_lib, schema) => {
    const open = await rejected(schema as StandardSchemaV1, [], { email: 'a@b.c', tajne: SECRET })
    expect(open.html).toContain(SECRET) // control: the library does quote it
    const { html, issues } = await rejected(schema as StandardSchemaV1, ['tajne'], { email: 'a@b.c', tajne: SECRET })
    expect(html).not.toContain(SECRET)
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ path: 'tajne', message: NEUTRAL })
  })

  it('a field named like a secret needs no declaration: the 422 does not quote it, flat, nested or in a list', async () => {
    const quoting = (path: string[]) => rejecting({ message: `was ${SECRET}`, path })
    for (const name of ['password', 'newPassword', 'members[1][passwort]', 'card.number']) {
      const { issues } = await rejected(quoting([name]), [], { [name]: SECRET })
      expect(issues, name).toEqual([{ path: name, message: NEUTRAL }])
    }
    const action = _defineActionWithId('act_json', quoting(['card', 'number']), async () => 1)
    const answer = (await action({ rows: [{ card: { number: SECRET } }] } as never)) as unknown as { data: { issues: { message: string }[] } }
    expect(answer.data.issues[0]!.message).toBe(NEUTRAL)
  })

  /** A schema that rejects everything with `issues` (each: its message, path and more). */
  const rejecting = (...issues: (Partial<StandardSchemaV1.Issue> & Record<string, unknown>)[]): StandardSchemaV1 => ({
    '~standard': { version: 1, vendor: 't', validate: () => ({ issues: issues as unknown as StandardSchemaV1.Issue[] }) },
  })
  const NEUTRAL = 'Invalid value'

  // [case, posted secret, the schema's message, kept?]
  it.each([
    ['a fixed sentence', 'Zq7vTk2m', 'At least 12 characters', true],
    ['three letters shared by chance (hunTER2, characTERs)', SECRET, 'At least 20 characters', true],
    ['four letters shared by chance', 'password1', 'Password is too weak', false],
    ['the whole value', SECRET, `Received "${SECRET}"`, false],
    ['a value cut by the library', SECRET, 'Received "hunt…"', false],
    ['the end of the value', SECRET, 'Must not end in "cret"', false],
    ['three characters of it', SECRET, 'Received "hun…"', true],
    ['another letter case', SECRET, 'HUNTER2 is too common', false],
    ['a letter whose lower case depends on its place', 'ΔΟΣ', 'was ΔΟΣΑ', false],
    ['an escaped quote (JSON)', 'a"b"c', 'was {"password":"a\\"b\\"c"}', false],
    ['an escaped quote (HTML)', 'a"b"c', 'was a&quot;b&#34;c', false],
    ['an escaped quote (HTML around JSON)', 'a"b"c', 'was a\\&quot;b\\&#x22;c', false],
    ['a control character (JSON)', 'a\nb', 'was a\\nb', false],
    ['a two-letter secret, whole', 'Qz', 'Received qZ', false],
    ['a three-letter secret, whole', '738', 'Received 1738', false],
    ['a three-letter secret, two characters of it', '738', 'Received 73…', true],
    ['a two-letter secret, absent', 'qz', 'At least 12 characters', true],
    ['an empty secret', '', 'At least 12 characters', true],
    ['a regrouped number', '123 456', 'was 123456', false],
    ['a number grouped by the message', '1234567', 'was 1,234,567', false],
    ['an IBAN in groups', 'GB82WEST12345698765432', 'not an IBAN: gb82 west 1234 …', false],
    ['groups joined by &nbsp;', '12345678', 'was 12&nbsp;34&nbsp;56', false],
    ['decomposed letters', 'žluťoučký', 'was "z\u030Clut\u030C…"', false],
    ['full-width digits', '\uFF17\uFF13\uFF18\uFF19', 'was 7389', false],
    ['a regrouped number of four digits', '12-34', 'was 1234', false],
    ['five letters and digits of a regrouped value', '12 34 56 78', 'was 12345', true],
    ['two digits left without the punctuation', '1-2', 'At least 12 characters', true],
    ['a common sentence and a common test password', 'Test1234!', 'At least 12 characters', true],
    ['only punctuation of it', 'ab-cd', 'Use - or _ between the parts', true],
  ])('a message with %s', async (_case, secret, message, kept) => {
    const { issues } = await rejected(rejecting({ message, path: ['password'] }), ['password'], { password: secret })
    expect(issues).toEqual([{ path: 'password', message: kept ? message : NEUTRAL }])
  })

  it('one rule for every issue and several secrets: the field itself, another field, the whole form', async () => {
    const { html, issues } = await rejected(
      rejecting(
        { message: 'At least 20 long', path: ['password'], code: 'min', key: 'k', params: { min: 20, actual: 14 } },
        { message: 'Six digits', path: ['pin'], params: { expected: '991144', max: 6 }, publicParams: true },
        { message: 'was 991144', path: ['pin'], code: 'digits' },
        { message: `${SECRET} is not an email`, path: ['email'] },
        { message: 'Passwords must match', path: [] },
        { message: `was ${JSON.stringify({ email: 'a@b.c', password: SECRET })}`, path: [] },
      ),
      ['password', 'pin'],
      { email: 'a@b.c', password: SECRET, pin: '991144' },
    )
    expect(issues).toEqual([
      { path: 'password', message: 'At least 20 long', code: 'min', key: 'k', params: { min: 20 } },
      { path: 'pin', message: 'Six digits', params: { max: 6 } },
      { path: 'pin', message: NEUTRAL, code: 'digits' },
      { path: 'email', message: NEUTRAL },
      { path: '', message: 'Passwords must match' },
      { path: '', message: NEUTRAL },
    ])
    expect(html).not.toContain(SECRET)
    expect(html).not.toContain('991144')
  })

  it('finds a secret in every row, in form fields and in a JSON body', async () => {
    const issue = { message: `${SECRET} is too short`, path: ['members', 1, 'password'] }
    const plain = { message: 'ada-visible is taken', path: ['members', 1, 'name'] }
    const { issues } = await rejected(rejecting(issue, plain), ['members[].password'], {
      'members[1][name]': 'ada-visible',
      'members[1][password]': SECRET,
    })
    expect(issues.map((i) => i.message)).toEqual([NEUTRAL, plain.message])

    const action = _defineActionWithId('act_json', rejecting(issue, plain), async () => 1, { secrets: ['members[].password'] })
    const answer = (await action({ members: [{ password: 'other' }, { name: 'ada-visible', password: SECRET }] } as never)) as unknown as {
      data: { issues: { message: string }[] }
    }
    expect(answer.data.issues.map((i) => i.message)).toEqual([NEUTRAL, plain.message])
  })

  it("a declared file counts by its whole name", async () => {
    const send = async (file: string, message: string, secrets = ['scan']) => {
      const action = _defineActionWithId('action_echo_signup', rejecting({ message, path: ['scan'] }), async () => 1, { secrets })
      const Page = () => h('p', null, JSON.stringify(useSubmission(action).result()))
      const body = new FormData()
      body.append('scan', new File(file === '' ? [] : ['x'], file))
      const html = await (await createServer({ routes: [{ path: '/signup', component: Page }] })(post(body))).text()

      return (templateOf(html).data as { issues: { message: string }[] }).issues[0]!.message
    }
    const quoting = 'Diagnosis-Ada.pdf is too large'
    expect(await send('diagnosis-ada.pdf', quoting)).toBe(NEUTRAL)
    expect(await send('diagnosis-ada.pdf', quoting, [])).toBe(quoting)
    // macOS sends decomposed letters.
    expect(await send('ne\u0301mec.pdf', 'n\u00E9mec.pdf is too large')).toBe(NEUTRAL)
    for (const [file, fixed] of [['diagnosis-ada.pdf', 'Choose a .pdf file'], ['photo.png', 'The photo is too large'], ['', 'Choose a file']] as const) {
      expect(await send(file, fixed)).toBe(fixed)
    }
  })

  describe('the development warning for a message that quotes an undeclared secret', () => {
    const warnings = async (secrets: string[], message: string, fields: Record<string, string>) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      warn.mockClear()
      const id = `act_quote_${Math.random()}`
      const action = _defineActionWithId(id, rejecting({ message, path: [] }), async () => 1, { secrets })
      const body = new FormData()
      for (const [name, value] of Object.entries(fields)) body.append(name, value)
      const send = () =>
        createServer({ routes: [{ path: '/s', component: () => null }] })(
          new Request(`${URL_OF}?_action=${encodeURIComponent(id)}`, { method: 'POST', body, headers: { origin: 'http://localhost' } }),
        )
      await send()
      await send()

      return warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('An input error of the action'))
    }

    it('names the field, once, and never the value', async () => {
      const seen = await warnings([], `was ${SECRET}`, { email: 'a@b.c', 'members[0][password]': SECRET })
      expect(seen).toHaveLength(1)
      expect(seen[0]).toContain('typed into "members.password"')
      expect(seen[0]).toContain('"Invalid value"')
      expect(seen[0]).not.toContain(SECRET)
      expect(await warnings([], 'was 123456', { otp: '123 456' })).toHaveLength(1)
    })

    it('is silent for a declared field, a fixed sentence and a name that does not look like a secret', async () => {
      expect(await warnings(['password'], `was ${SECRET}`, { password: SECRET })).toEqual([])
      expect(await warnings([], 'Too weak', { password: SECRET })).toEqual([])
      // [typed, a fixed sentence]: a piece shared by chance, a word of the sentence, a short number.
      for (const [typed, message] of [
        ['password123', 'Password must be at least 12 characters'],
        ['mytoken99', 'Invalid token'],
        ['invalid', 'Invalid token'],
        ['expired', 'This link has expired'],
        ['password', 'Password is too weak'],
        ['12', 'At least 12 characters'],
        ['128', 'At most 128 characters'],
      ] as const) {
        expect(await warnings([], message, { password: typed }), typed).toEqual([])
      }
      expect(await warnings([], `was ${SECRET}`, { nick: SECRET })).toEqual([])
    })

    it('is silent in production', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      try {
        expect(await warnings([], `was ${SECRET}`, { password: SECRET })).toEqual([])
      } finally {
        vi.unstubAllEnvs()
      }
    })
  })

  it('past the compared length every message is neutral, and nothing gets slow', () => {
    const quotes = (secret: string, text: string) => secretQuoteTest(['password'], { password: secret })(text)
    // The digits stop at the limit, so nothing but the limit can answer yes.
    expect(quotes('1'.repeat(SECRET_COMPARE_LIMIT), 'At least 12 characters')).toBe(false)
    expect(quotes('1'.repeat(SECRET_COMPARE_LIMIT + 1), 'At least 12 characters')).toBe(true)
    expect(quotes('1111', 'x'.repeat(MESSAGE_COMPARE_LIMIT))).toBe(false)
    expect(quotes('1111', 'x'.repeat(MESSAGE_COMPARE_LIMIT + 1))).toBe(true)
    // Nothing declared, or nothing posted under it: nothing to hide at any length.
    expect(secretQuoteTest([], { nick: SECRET })(SECRET)).toBe(false)
    expect(quotes('', 'x'.repeat(MESSAGE_COMPARE_LIMIT + 1))).toBe(false)
    // A deeply nested body neither overflows the stack nor takes quadratic time.
    let deep: unknown = SECRET
    for (let i = 0; i < 100_000; i++) deep = { a: deep }
    const start = performance.now()
    expect(secretQuoteTest(['a'], deep)(SECRET)).toBe(true)
    expect(secretQuoteTest(['a.b'], deep)(SECRET)).toBe(false)
    expect(performance.now() - start).toBeLessThan(5000)
  })

  it('a post with many declared files costs a bounded number of comparisons, and past the limit every message is neutral', () => {
    // Every name has its own length, so each one costs a read of the message.
    const files = (count: number) => ({ scan: Array.from({ length: count }, (_, i) => new File([], 'z'.repeat(i + 5))) })
    const message = 'At least 12 characters'.repeat(10)
    const compare = (count: number) => {
      const quotes = secretQuoteTest(['scan'], files(count))
      const has = Set.prototype.has
      let comparisons = 0
      Set.prototype.has = function (value) {
        comparisons++

        return has.call(this, value)
      }
      try {
        return { neutral: quotes(message), comparisons }
      } finally {
        Set.prototype.has = has
      }
    }
    const most = compare(SECRET_FILE_LIMIT)
    expect(most.neutral).toBe(false)
    expect(most.comparisons).toBeGreaterThan(0)
    expect(most.comparisons).toBeLessThanOrEqual(SECRET_FILE_LIMIT * message.length)
    expect(compare(SECRET_FILE_LIMIT + 1)).toEqual({ neutral: true, comparisons: 0 })
    expect(compare(180)).toEqual({ neutral: true, comparisons: 0 })
    // Only files count: a form may post many declared text fields.
    expect(secretQuoteTest(['pin'], { pin: Array.from({ length: 180 }, () => '7391') })(message)).toBe(false)
  })

  it.each(['pin', 'newPassword', 'heslo', 'card[number]'])('a text field named %s is not kept, without being declared', async (name) => {
    const seen = await visit(
      [],
      (action) => () => {
        const echoed = formEcho(useSecretForm(['email', name]), useSubmission(action))

        return h(Form, { action }, h('input', echoed('email')), h('input', echoed(name)))
      },
      { email: 'ada@example.com', [name]: SECRET },
    )
    expect(seen.html).toContain(`name="${name}"`)
    expect(seen.html).toContain('value="ada@example.com"')
    expect(seen.html).not.toContain(SECRET)
  })

  describe('a password field, whatever it is called', () => {
    const NAME = 'tajne' // no list knows it
    type Pages = Record<string, (action: never) => () => unknown>
    const bound = (action: never) => formEcho(useSecretForm(['email', NAME]), useSubmission(action))
    const PAGES: Pages = {
      'the type before the binding': (action) => () => {
        const echoed = bound(action)

        return h(Form, { action }, h('input', echoed('email')), h('input', { type: 'password', ...echoed(NAME) }))
      },
      'the type after the binding': (action) => () => {
        const echoed = bound(action)

        return h(Form, { action }, h('input', echoed('email')), h('input', { ...echoed(NAME), type: 'password' }))
      },
      'the type from an accessor, in a component that renders late': (action) => () => {
        const echoed = bound(action)
        const Late = async () => {
          await new Promise((resolve) => setTimeout(resolve, 10))

          return h('input', { ...echoed(NAME), type: () => 'password' })
        }

        return h(Form, { action }, h('input', echoed('email')), h(Suspense, { fallback: h('i', null) }, h(Late as never, null)))
      },
      'the value read by hand': (action) => () => {
        const sub = useSubmission(action)

        return h(Form, { action }, h('input', bound(action)('email')), h('input', { type: 'password', name: NAME, value: sub.echo(NAME) }))
      },
      'a second field that shows it as text': (action) => () => {
        const echoed = bound(action)

        return h(Form, { action }, h('input', echoed('email')), h('input', { name: NAME }), h('input', { type: 'password', ...echoed(NAME) }))
      },
      'the default value of the element': (action) => () =>
        h(Form, { action }, h('input', bound(action)('email')), h('input', { type: 'password', name: NAME, defaultValue: useSubmission(action).echo(NAME) })),
    }

    const cases = Object.entries(PAGES).flatMap(([name, page]) => (['string', 'stream'] as const).map((mode) => [name, mode, page] as const))
    it.each(cases)('has no typed value anywhere in the answer: %s (%s)', async (_name, mode, page) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      warn.mockClear()
      const action = _defineActionWithId('action_echo_signup', async () => fail(422, { error: 'no' }))
      const server = createServer({ routes: [{ path: '/signup', component: page(action as never) as never }], config: { ssr: { mode } } })
      const html = await (await server(urlencoded({ email: 'ada@example.com', [NAME]: SECRET }))).text()
      expect(html).toMatch(/<input[^>]*type="password"/)
      expect(html).not.toContain(SECRET)
      // The rest of the form is still kept.
      expect(templateOf(html).echo).toEqual({ email: 'ada@example.com' })
      expect(html).toMatch(/value="ada@example.com"/)
      expect(warn.mock.calls.flat().filter((m) => String(m).includes('[Pyreon]'))).toEqual([])
    })

    it('a stored value the app itself shows there stays', async () => {
      const action = _defineActionWithId('action_echo_signup', async () => fail(422, { error: 'no' }))
      const Page = () => {
        const form = useForm({ initialValues: { apiKey: 'sk-stored-1', email: '' }, onSubmit: () => {} })

        return h(Form, { action }, h('input', formEcho(form, useSubmission(action))('email')), h('input', { type: 'password', name: 'apiKey', value: 'sk-stored-1' }))
      }
      const server = createServer({ routes: [{ path: '/signup', component: Page }] })
      expect(await (await server(urlencoded({ email: 'a@b.c', apiKey: 'typed-over-it' }))).text()).toContain('value="sk-stored-1"')
    })
  })

  it("bound with { type: 'password' } it is never filled, and the page has nothing to take out", async () => {
    const action = _defineActionWithId('action_echo_signup', async () => fail(422, {}))
    let bag: { value: () => unknown; name: string } | undefined
    const Page = () => {
      const echoed = formEcho(useSecretForm(['tajne']), useSubmission(action))
      bag = echoed('tajne', { type: 'password' }) as never

      // Rendered as text, so only the binder protects it.
      return h(Form, { action }, h('input', { type: 'text', ...(bag as object) }))
    }
    const html = await (await createServer({ routes: [{ path: '/signup', component: Page }] })(urlencoded({ tajne: SECRET }))).text()
    expect(bag!.value()).toBe('')
    expect(bag!.name).toBe('tajne')
    expect(html).not.toContain(SECRET)
  })

  describe('the data a handler returns with fail()', () => {
    /** The data the page and an enhanced post get, and the development warnings. */
    async function returned(handler: (values: Record<string, unknown>) => unknown, fields: Record<string, string>, secrets = ['tajne', 'account.pin']) {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      warn.mockClear()
      const id = `act_data_${Math.random().toString(36).slice(2)}`
      const action = _defineActionWithId(id, async ({ formData }) => fail(422, handler(Object.fromEntries(formData!))), { secrets })
      let seen: unknown
      const Page = () => {
        seen = useSubmission(action).result()

        return null
      }
      const server = createServer({ routes: [{ path: '/signup', component: Page }] })
      const send = (headers: Record<string, string>) =>
        server(new Request(`http://localhost/signup?_action=${id}`, { method: 'POST', body: new URLSearchParams(fields), headers: { origin: 'http://localhost', ...headers } }))
      await (await send({})).text()
      const enhanced = (await (await send({ 'x-zero-action': '1' })).json()) as { data: unknown }
      expect(enhanced.data).toEqual(JSON.parse(JSON.stringify(seen)))

      return { data: enhanced.data, warned: warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('fail() data')) }
    }

    it('has no posted value of a declared secret, at any depth, and the warning names the key once', async () => {
      const fields = { email: 'a@b.c', tajne: SECRET, 'account.pin': '99 11 22' }
      const { data, warned } = await returned((values) => ({ error: 'no', values, rows: [{ account: { pin: 991122, id: 7 } }, { tajne: ` ${SECRET}` }] }), fields)
      expect(data).toEqual({ error: 'no', values: { email: 'a@b.c' }, rows: [{ account: { id: 7 } }, {}] })
      expect(warned).toHaveLength(4)
      expect(warned.join()).toContain('"values.tajne"')
      expect(warned.join()).toContain('"rows.account.pin"')
      expect(warned.join()).not.toContain(SECRET)
    })

    it('keeps a message about the field, and says nothing of the value in it', async () => {
      const { data, warned } = await returned(() => ({ errors: { tajne: 'Too short', email: 'Taken' } }), { tajne: SECRET })
      expect(data).toEqual({ errors: { tajne: 'Too short', email: 'Taken' } })
      expect(warned).toEqual([])
      expect((await returned(() => ({ errors: { tajne: `was ${SECRET}` } }), { tajne: SECRET })).data).toEqual({ errors: { tajne: NEUTRAL } })
    })

    it('leaves out what was posted under a name that reads like a secret, without a declaration', async () => {
      const { data, warned } = await returned((values) => ({ values }), { password: SECRET, nick: 'ada' }, [])
      expect(data).toEqual({ values: { nick: 'ada' } })
      expect(warned).toHaveLength(1)
      expect(warned[0]).toContain('"values.password"')
      expect(warned[0]).not.toContain(SECRET)
    })

    it('is silent and the same in production', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      try {
        expect(await returned((values) => ({ values }), { tajne: SECRET })).toEqual({ data: { values: {} }, warned: [] })
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('a handler that validates by itself: no issue quotes a secret, declared or named like one', async () => {
      const issues = [
        { path: 'tajne', message: `received "${SECRET}"`, code: 'regex', params: { min: 12, actual: SECRET } },
        { path: 'password', message: 'received "swordfish-9"', params: { got: 'swordfish-9' } },
        { path: 'email', message: 'Taken', params: { min: 1 }, extra: true },
        'no issue',
      ]
      const { data } = await returned(() => ({ issues }), { tajne: SECRET, password: 'swordfish-9' })
      expect(data).toEqual({
        issues: [
          { path: 'tajne', message: NEUTRAL, code: 'regex', params: { min: 12 } },
          { path: 'password', message: NEUTRAL },
          { path: 'email', message: 'Taken', params: { min: 1 } },
          'no issue',
        ],
      })
    })

    it('leaves other objects alone, and does not follow a value into itself forever', async () => {
      const date = new Date(0)
      const own: Record<string, unknown> = { when: date, tajne: SECRET }
      own.self = own
      const action = _defineActionWithId('act_cycle', async () => fail(422, own), { secrets: ['tajne'] })
      const result = (await action({ tajne: SECRET } as never)) as unknown as { data: Record<string, unknown> }
      expect(result.data.when).toBe(date)
      expect(result.data.self).toBe(result.data)
      expect('tajne' in result.data).toBe(false)
      // What the handler built is not changed, and data without a secret is passed on as it is.
      expect(own.tajne).toBe(SECRET)
      const plain = { ok: false }
      const other = _defineActionWithId('act_plain', async () => fail(422, plain), { secrets: ['tajne'] })
      expect(((await other({ tajne: SECRET } as never)) as unknown as { data: unknown }).data).toBe(plain)
    })
  })

  it('the server sends at most 1,000 issues, and no message longer than the browser reads', async () => {
    let read = 0
    const many = Array.from({ length: 5000 }, (_, i) => ({
      path: [`f${i}`],
      get message() {
        read++

        return 'x'.repeat(i === 0 ? 3000 : 1)
      },
    }))
    const schema = { '~standard': { version: 1, vendor: 't', validate: () => ({ issues: many }) } } as unknown as StandardSchemaV1
    const byHandler = _defineActionWithId('act_many_2', async () => fail(422, { issues: many.map((i) => ({ path: i.path[0], message: 'x' })) }))
    for (const action of [_defineActionWithId('act_many', schema, async () => 1), byHandler]) {
      read = 0
      const failure = await action({} as never)
      expect(fieldIssuesOf(failure)).toHaveLength(1000)
      if (action !== byHandler) expect(read).toBeLessThan(5000)
    }
  })

  it.each([
    ['a BigInt', () => ({ id: 10n })],
    ['a value that contains itself', () => {
      const own: Record<string, unknown> = {}
      own.own = own

      return own
    }],
  ])('a result JSON cannot hold (%s) is reported, and the page is whole', async (_name, result) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    logged.mockClear()
    for (const mode of ['string', 'stream'] as const) {
      const onError = vi.fn()
      const action = _defineActionWithId('action_echo_signup', async () => result())
      const Page = () => h('main', null, h(Form, { action }), String(useSubmission(action).status()))
      const server = createServer({ routes: [{ path: '/signup', component: Page }], config: { ssr: { mode } }, onError })
      const html = await (await server(urlencoded({ email: 'x' }))).text()
      expect(html).toContain('</html>')
      expect(html).not.toContain('data-zero-action-result')
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0]![1]).toMatchObject({ phase: 'action' })
    }
    expect(String(logged.mock.calls[0]![0])).toContain('cannot be sent to the browser')
  })

  it('what a failed post says is on the form with one effect in the component (the example of the docs), also without JavaScript', async () => {
    let answer: () => unknown = () => fail(422, { issues: [{ path: 'email', message: 'Already taken' }, { path: '', message: 'Try again' }] })
    const action = _defineActionWithId('action_echo_signup', async () => answer())
    const Page = () => {
      const sub = useSubmission(action)
      const form = useSecretForm(['email'])
      effect(() => {
        const result = sub.result()
        if (result && 'issues' in result) return setIssues(form, result.issues)
        const message = result && 'error' in result ? String(result.error) : sub.error() && 'Could not sign up'
        setIssues(form, message ? [{ path: '', message }] : [])
      })

      return h(Form, { action }, h('i', null, () => form.fields.email!.error()), h('b', null, () => formMessage(form, 'Failed')))
    }
    const html = async () => (await createServer({ routes: [{ path: '/signup', component: Page }] })(urlencoded({ email: 'x' }))).text()
    expect(await html()).toMatch(/<i>(<!--.*?-->)?Already taken/)
    expect(await html()).toMatch(/<b>(<!--.*?-->)?Try again/)
    answer = () => fail(409, { error: 'This name is taken' })
    expect(await html()).toMatch(/<b>(<!--.*?-->)?This name is taken/)
    answer = () => {
      throw new Error('db broke')
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await html()).toMatch(/<b>(<!--.*?-->)?Could not sign up/)
  })

  it('a CSRF token still works: the handler reads the posted one, the page shows the new one', async () => {
    let posted: unknown
    let issued = 0
    const action = _defineActionWithId('action_echo_signup', async ({ formData }) => {
      posted = formData?.get('csrfToken')

      return fail(422, { error: 'no' })
    })
    const Page = () => {
      const echoed = formEcho(useSecretForm(['email']), useSubmission(action))

      return h(Form, { action }, h('input', { type: 'hidden', name: 'csrfToken', value: `issued-${++issued}` }), h('input', echoed('email')))
    }
    const server = createServer({ routes: [{ path: '/signup', component: Page }] })
    expect(await (await server(new Request('http://localhost/signup'))).text()).toContain('value="issued-1"')
    const html = await (await server(urlencoded({ email: 'a@b.c', csrfToken: 'issued-1' }))).text()
    expect(posted).toBe('issued-1')
    expect(html).toContain('value="issued-2"')
    expect(html).not.toContain('issued-1')
    expect(html).toContain('value="a@b.c"')
  })

  describe('the development warnings for a field that is not kept', () => {
    const warnings = async (page: (action: never) => () => unknown, fields: Record<string, string>, secrets: string[] = []) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      warn.mockClear()
      const id = `act_unkept_${Math.random()}`
      const action = _defineActionWithId(id, async () => fail(422, {}), { secrets })
      const server = createServer({ routes: [{ path: '/s', component: page(action as never) as never }] })
      const send = async () =>
        (
          await server(
            new Request(`${URL_OF}?_action=${encodeURIComponent(id)}`, {
              method: 'POST',
              body: new URLSearchParams(fields),
              headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded' },
            }),
          )
        ).text()
      await (await server(new Request(URL_OF))).text()
      expect(warn.mock.calls).toEqual([])
      await send()
      await send()

      return warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('[Pyreon]'))
    }
    const inputs = (type: string, ...names: string[]) => (action: never) => () => {
      const echoed = formEcho(useSecretForm(names), useSubmission(action))

      return h(Form, { action }, ...names.map((n) => h('input', { type, ...echoed(n) })))
    }

    it('says once that a field is not kept because of its name, and how to keep it', async () => {
      const seen = await warnings(inputs('text', 'email', 'pin'), { email: 'a@b.c', pin: '1234' })
      expect(seen).toHaveLength(1)
      expect(seen[0]).toContain(`"pin" isn't kept because of its name`)
      expect(seen[0]).toContain('rename the field')
      expect(seen[0]).not.toContain('1234')
    })

    it('is silent for a declared field and for a password field, which are empty on purpose', async () => {
      expect(await warnings(inputs('text', 'pin'), { pin: '1234' }, ['pin'])).toEqual([])
      expect(await warnings(inputs('password', 'password', 'tajne'), { password: SECRET, tajne: SECRET })).toEqual([])
    })

    it('says that a value read for no field does not reach the browser', async () => {
      const page = (action: never) => () => h('p', null, useSubmission(action).echo('q'))
      const seen = await warnings(page, { q: 'typed' })
      expect(seen).toHaveLength(1)
      expect(seen[0]).toContain('no input, textarea or select named "q"')
      expect(seen[0]).not.toContain('typed')
    })

    it('is silent in production', async () => {
      vi.stubEnv('NODE_ENV', 'production')
      try {
        expect(await warnings(inputs('text', 'pin'), { pin: '1234' })).toEqual([])
      } finally {
        vi.unstubAllEnvs()
      }
    })
  })

  it('knows a secret by its name, and leaves the others alone', () => {
    for (const name of [
      'password', 'PASSWORD', 'newPassword', 'password2', 'password_confirm', 'confirm-password', 'pass_word', 'pass', 'user_pass', 'account.password',
      'members[0][passwd]', 'userPwd', 'passcode', 'passphrase', 'apiSecret', 'access_token', 'csrftoken', 'csrf-token', 'tokenConfirm', 'otp', 'otpCode', 'totp',
      'pin', 'PIN', 'userPIN', 'PINCode', 'new_pin', 'newpin', 'pin2', 'card[cvc]', 'CVV', 'cardNumber', 'card_number', 'card.number', 'card[no]', 'cardnumber', 'CC-Number', 'ccnum', 'creditCard',
      'passWord', 'OTPCode', 'accessTokens', 'apiKey', 'api_keys', 'privateKey', 'recoveryCode', 'backup-codes', 'mfa', 'passwort', 'Kennwort', 'heslo', 'noveHeslo', 'heslo_znovu', 'contrase\u00F1a', 'contrasen\u0303a', 'motDePasse', 'mot_de_passe', 'mdp', 'senha', 'wachtwoord', 'haslo', 'has\u0142o',
    ]) {
      expect(looksLikeSecret(name), name).toBe(true)
    }
    for (const name of [
      'email', 'hotpot', 'laptop', 'tokenizer', 'bio', 'cvcode', '', 'cc', 'cardName', 'cardNotes', 'discard', 'shopping', 'spin', 'pinned', 'compass', 'passenger', 'passport',
      'secretary', 'account.no', 'accountNumber', 'number', 'phone', 'maxTokens', 'iban', 'ssn', 'keyboard', 'primaryKey', 'postCode', '0', '[]', '用户名',
    ]) {
      expect(looksLikeSecret(name), name).toBe(false)
    }
    // Posted names can be anything, of any length.
    const start = performance.now()
    for (const part of ['A', 'aA', 'password'.slice(0, 5), 'cc ', '-', '\u0301']) looksLikeSecret(part.repeat(200_000))
    expect(performance.now() - start).toBeLessThan(3000)
  })
})
