/**
 * Echo after a failed no-JS form post, end to end through `createServer`:
 * `formEcho(form, useSubmission(action))` (`@pyreon/form/echo`) + `registerSensitive`.
 *
 * The contract under test:
 *  - only fields bound through the formEcho binder get their posted value back;
 *  - a `registerSensitive` field never does — no option turns it on — and
 *    neither does an un-opted field or a file;
 *  - echoed values are escaped on every path (attribute, textarea text, select);
 *  - the hydration template carries only the echoed names, never the post;
 *  - the answer is `private, no-store`;
 *  - posted values over the cap are not kept;
 *  - concurrent posts never see each other's values.
 *
 * Bisect: (1) serialize the whole snapshot in `<Form>` — `JSON.stringify(hydrated)`
 * with `posted` as a plain record — and the password / sensitive / un-opted
 * cases fail with the posted secrets in the template; (2) set `no-store`
 * instead of `private, no-store` and the header assertion fails; (3) drop the
 * `typeof value !== 'string'` skip in `postedForEcho` and the file case fails.
 */
import { h } from '@pyreon/core'
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'
import { registerSensitive } from '@pyreon/form/sensitive'
import type { RouteRecord } from '@pyreon/router'
import { afterEach, describe, expect, it } from 'vitest'
import { _defineActionWithId, _resetActions } from '../internal'
import { fail, Form, useSubmission } from '../actions'
import { createServer } from '../entry-server'
import { ECHO_LIMIT_BYTES, postedForEcho } from '../form'

const XSS = `"><script>alert(1)</script></textarea><img src=x onerror=alert(1)>`

function makeAction() {
  return _defineActionWithId('action_echo_signup', async ({ formData }) => {
    const email = String(formData?.get('email') ?? '')
    return email === 'ok@example.com'
      ? { ok: true }
      : fail(422, { error: 'Invalid input', issues: [{ path: 'email', message: 'Taken' }] })
  })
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
        h('input', registerSensitive(form, 'password')),
        h('input', registerSensitive(form, 'pin', { type: 'text' })),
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
  it('echoes only opted-in fields, never a password, a sensitive field, an un-opted field or a file', async () => {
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
    expect([...(postedForEcho(fd) ?? [])]).toEqual([['email', 'a@b.c']])
    expect(postedForEcho(new FormData())).toBeUndefined()
    expect(postedForEcho(null)).toBeUndefined()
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
