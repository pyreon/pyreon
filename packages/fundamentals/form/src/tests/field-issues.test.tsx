/**
 * `@pyreon/form` consumes the stack's one issue shape (`FieldIssue` from
 * `@pyreon/validation`): `setIssues`, `formError`, `formatIssue`, and an
 * `onSubmit` that throws or returns an issue carrier. `FieldState.error` is
 * read-only — the form owns a field's error.
 *
 * ALONE: the carriers below are plain values (no http / zero import); the
 * thrown `@pyreon/validate` `ValidationError` is the one real carrier, a
 * devDependency this package already has.
 */
import { s } from '@pyreon/validate'
import type { FieldIssue } from '@pyreon/validation'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { Computed } from '@pyreon/reactivity'
import type { FieldError } from '../index'
import { useForm } from '../index'

const issue = (path: string, message: string, extra: Partial<FieldIssue> = {}): FieldIssue => ({ path, message, ...extra })

afterEach(() => {
  document.body.innerHTML = ''
})

describe('setIssues', () => {
  it('replaces every field error, routes dot paths, keeps the first issue per field, and focuses', () => {
    const form = useForm({
      initialValues: { title: '', 'address.city': '', shipping: { zip: '' } as { zip: string }, body: '' },
      onSubmit: () => {},
    })
    const titleEl = document.body.appendChild(document.createElement('input'))
    titleEl.id = form.register('title').id
    form.setFieldError('body', 'stale')

    form.setIssues([
      issue('title', 'Too short'),
      issue('title', 'second — ignored'),
      issue('address.city', 'Unknown city'),
      issue('shipping.zip', 'Bad zip'),
    ])

    expect(form.fields.title.error()).toBe('Too short')
    expect(form.fields['address.city'].error()).toBe('Unknown city')
    expect(form.fields.shipping.error()).toBe('Bad zip')
    expect(form.fields.body.error()).toBeUndefined()
    expect(form.formError()).toBeUndefined()
    expect(document.activeElement).toBe(titleEl)
  })

  it('an issue matching no field (path "" or an unknown name) is the form-level error', () => {
    const form = useForm({ initialValues: { email: '' }, onSubmit: () => {} })
    form.setIssues([issue('', 'Wrong email or password'), issue('nope', 'never shown')])
    expect(form.formError()).toBe('Wrong email or password')
    expect(form.isValid()).toBe(true)
    form.clearErrors()
    expect(form.formError()).toBeUndefined()
  })

  it('formatIssue decides the text (translation by key and params)', () => {
    const t = (key: string, params?: Record<string, unknown>) => `${key}:${String(params?.min)}`
    const form = useForm({
      initialValues: { title: '' },
      onSubmit: () => {},
      formatIssue: (i) => (i.key ? t(i.key, i.params) : i.message),
    })
    form.setIssues([issue('title', 'Too short', { key: 'validate.string.min', params: { min: 3 } })])
    expect(form.fields.title.error()).toBe('validate.string.min:3')
  })
})

describe('onSubmit routes issue carriers onto the fields', () => {
  // Bisect: with the `fieldIssuesOf` checks removed from runSubmit, the thrown
  // carriers below land in `submitError` and every field stays valid.
  it('a thrown @pyreon/validate ValidationError', async () => {
    const schema = s.object({ title: s.string().min(3) })
    const form = useForm({
      initialValues: { title: 'x' },
      onSubmit: (values) => {
        schema.parseOrThrow(values)
      },
    })
    await form.handleSubmit()
    expect(form.fields.title.error()).toEqual(expect.any(String))
    expect(form.submitError()).toBeUndefined()
    expect(form.isSubmitSuccessful()).toBe(false)
  })

  it('a thrown 4xx-like carrier (the global protocol key) and a RETURNED failure carrier', async () => {
    const thrown = {
      [Symbol.for('pyreon.fieldIssues')]: () => [{ path: 'title', message: 'Taken' }],
    }
    const a = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => {
        throw thrown
      },
    })
    await a.handleSubmit({ rethrow: true })
    expect(a.fields.title.error()).toBe('Taken')

    const carrier = { [Symbol.for('pyreon.fieldIssues')]: () => [{ path: '', message: 'Try later' }] }
    const b = useForm({ initialValues: { title: 'x' }, onSubmit: async () => carrier })
    await b.handleSubmit()
    expect(b.formError()).toBe('Try later')
    expect(b.isSubmitSuccessful()).toBe(false)
  })

  it('a thrown plain { issues } is routed; a RETURNED plain { issues } is a successful result', async () => {
    const a = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => {
        throw { issues: [{ path: 'title', message: 'Taken' }] }
      },
    })
    await a.handleSubmit()
    expect(a.fields.title.error()).toBe('Taken')
    // A list of tickets is data, not a validation answer.
    const tickets = { issues: [{ path: 'repo', message: 'Crash on start' }] }
    const b = useForm({ initialValues: { title: 'x' }, onSubmit: async () => tickets })
    await b.handleSubmit()
    expect(b.fields.title.error()).toBeUndefined()
    expect(b.formError()).toBeUndefined()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('any other throw is still submitError; any other return is a success', async () => {
    const boom = new Error('boom')
    const a = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => {
        throw boom
      },
    })
    await a.handleSubmit()
    expect(a.submitError()).toBe(boom)
    const b = useForm({ initialValues: { title: 'x' }, onSubmit: () => ({ id: 1 }) })
    await b.handleSubmit()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('the next submit clears the form-level error', async () => {
    let fail = true
    const form = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => (fail ? { [Symbol.for('pyreon.fieldIssues')]: () => [{ path: '', message: 'Nope' }] } : undefined),
    })
    await form.handleSubmit()
    expect(form.formError()).toBe('Nope')
    fail = false
    await form.handleSubmit()
    expect(form.formError()).toBeUndefined()
  })
})

describe('FieldState.error is read-only', () => {
  it('has no set at runtime or in the type; setFieldError writes it', () => {
    const form = useForm({ initialValues: { title: '' }, onSubmit: () => {} })
    const error = form.fields.title.error
    expectTypeOf(error).toEqualTypeOf<Computed<FieldError>>()
    expect('set' in error).toBe(false)
    // @ts-expect-error — the form owns a field's error
    expect(() => error.set('x')).toThrow(TypeError)
    form.setFieldError('title', 'Required')
    expect(error()).toBe('Required')
  })
})

describe('register', () => {
  it('returns the field name for a native form post', () => {
    const form = useForm({ initialValues: { email: '', ok: false, avatar: null as FileList | null }, onSubmit: () => {} })
    expect(form.register('email').name).toBe('email')
    expect(form.register('ok', { type: 'checkbox' }).name).toBe('ok')
    expect(form.register('avatar', { type: 'file' }).name).toBe('avatar')
  })

  it('a password registration carries type="password" and binds in the browser', () => {
    const form = useForm({ initialValues: { password: 'p', pin: '' }, onSubmit: () => {} })
    const pw = form.register('password', { type: 'password' })
    expect(pw.type).toBe('password')
    expect(pw.value?.()).toBe('p')
    const pin = form.register('pin', { sensitive: true })
    expect(pin.type).toBeUndefined()
    expect(pin.value).toBe(form.fields.pin.value)
  })

  it('unregisterField drops every cached binding of the field, password and sensitive ones included', () => {
    const form = useForm({ initialValues: { name: '' }, onSubmit: () => {} })
    form.registerField('secret', '')
    const reg = form.register as (f: string, o?: object) => { value?: unknown }
    const before = [reg('secret', { type: 'password' }), reg('secret', { sensitive: true }), reg('secret')]
    form.unregisterField('secret')
    form.registerField('secret', '')
    const after = [reg('secret', { type: 'password' }), reg('secret', { sensitive: true }), reg('secret')]
    after.forEach((bag, i) => {
      expect(bag).not.toBe(before[i])
      expect(bag.value).toBe((form.fields as Record<string, { value: unknown }>)['secret']!.value)
    })
  })

  it('dev-warns once when a plainly registered field is typed into an <input type="password">', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const form = useForm({ initialValues: { password: '' }, onSubmit: () => {} })
    const el = document.createElement('input')
    el.type = 'password'
    el.value = 'x'
    const { onInput } = form.register('password')
    onInput({ target: el } as unknown as Event)
    onInput({ target: el } as unknown as Event)
    const ours = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('<input type="password">'))
    expect(ours).toHaveLength(1)
    expect(ours[0]).toContain(`register("password", { type: 'password' })`)
    warn.mockRestore()
  })
})
