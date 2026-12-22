/**
 * `@pyreon/form/issues` consumes the stack's one issue shape (`FieldIssue`
 * from `@pyreon/validation`): `setIssues`, `formError`, `formatIssue`, and the
 * `issues: fieldIssues()` option that routes what `onSubmit` throws or returns.
 * The core: `FieldState.error` is read-only, `register` carries `name`, and the
 * core alone knows no carriers.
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
import { fieldIssues, formError, setIssues } from '../issues'
import { registerSensitive } from '../sensitive'

const issue = (path: string, message: string, extra: Partial<FieldIssue> = {}): FieldIssue => ({ path, message, ...extra })
const carrierOf = (list: unknown[]) => ({ [Symbol.for('pyreon.fieldIssues')]: () => list })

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

    setIssues(form, [
      issue('title', 'Too short'),
      issue('title', 'second — ignored'),
      issue('address.city', 'Unknown city'),
      issue('shipping.zip', 'Bad zip'),
    ])

    expect(form.fields.title.error()).toBe('Too short')
    expect(form.fields['address.city'].error()).toBe('Unknown city')
    expect(form.fields.shipping.error()).toBe('Bad zip')
    expect(form.fields.body.error()).toBeUndefined()
    expect(formError(form)).toBeUndefined()
    expect(document.activeElement).toBe(titleEl)
  })

  it('an issue matching no field (path "" or an unknown name) is the form-level error, until setIssues(form, [])', () => {
    const form = useForm({ initialValues: { email: '' }, onSubmit: () => {} })
    setIssues(form, [issue('', 'Wrong email or password'), issue('nope', 'never shown')])
    expect(formError(form)).toBe('Wrong email or password')
    expect(form.isValid()).toBe(true)
    setIssues(form, [])
    expect(formError(form)).toBeUndefined()
  })

  it('formatIssue decides the text (translation by key and params); focus: false leaves focus alone', () => {
    const t = (key: string, params?: Record<string, unknown>) => `${key}:${String(params?.min)}`
    const form = useForm({ initialValues: { title: '' }, onSubmit: () => {} })
    const el = document.body.appendChild(document.createElement('input'))
    el.id = form.register('title').id
    setIssues(form, [issue('title', 'Too short', { key: 'validate.string.min', params: { min: 3 } })], {
      formatIssue: (i) => (i.key ? t(i.key, i.params) : i.message),
      focus: false,
    })
    expect(form.fields.title.error()).toBe('validate.string.min:3')
    expect(document.activeElement).not.toBe(el)
  })
})

describe('useForm({ issues: fieldIssues() }) routes onSubmit outcomes onto the fields', () => {
  it('a thrown @pyreon/validate ValidationError', async () => {
    const schema = s.object({ title: s.string().min(3) })
    const form = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: (values) => {
        schema.parseOrThrow(values)
      },
    })
    await form.handleSubmit()
    expect(form.fields.title.error()).toEqual(expect.any(String))
    expect(form.submitError()).toBeUndefined()
    expect(form.isSubmitSuccessful()).toBe(false)
  })

  it('a thrown protocol carrier and a RETURNED failure carrier', async () => {
    const a = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => {
        throw carrierOf([{ path: 'title', message: 'Taken' }])
      },
    })
    await a.handleSubmit({ rethrow: true })
    expect(a.fields.title.error()).toBe('Taken')

    const b = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: async () => carrierOf([{ path: '', message: 'Try later' }]),
    })
    await b.handleSubmit()
    expect(formError(b)).toBe('Try later')
    expect(b.isSubmitSuccessful()).toBe(false)
  })

  // Bisect: route a RETURNED plain `{ issues }` like a thrown one (drop the
  // `isIssueCarrier` check in `fieldIssues`) and the tickets land on the form.
  it('a thrown plain { issues } is routed; a RETURNED plain { issues } is a successful result', async () => {
    const a = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => {
        throw { issues: [{ path: 'title', message: 'Taken' }] }
      },
    })
    await a.handleSubmit()
    expect(a.fields.title.error()).toBe('Taken')
    // A list of tickets is data, not a validation answer.
    const tickets = { issues: [{ path: '', message: 'Crash on start' }] }
    const b = useForm({ initialValues: { title: 'x' }, issues: fieldIssues(), onSubmit: async () => tickets })
    await b.handleSubmit()
    expect(formError(b)).toBeUndefined()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('any other throw is still submitError; any other return is a success', async () => {
    const boom = new Error('boom')
    const a = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => {
        throw boom
      },
    })
    await a.handleSubmit()
    expect(a.submitError()).toBe(boom)
    const b = useForm({ initialValues: { title: 'x' }, issues: fieldIssues(), onSubmit: () => ({ id: 1 }) })
    await b.handleSubmit()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('the next submit clears the form-level error', async () => {
    let fail = true
    const form = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => (fail ? carrierOf([{ path: '', message: 'Nope' }]) : undefined),
    })
    await form.handleSubmit()
    expect(formError(form)).toBe('Nope')
    fail = false
    await form.handleSubmit()
    expect(formError(form)).toBeUndefined()
  })

  it('without the option the core knows no carriers: a thrown carrier is a submitError', async () => {
    const thrown = carrierOf([{ path: 'title', message: 'Taken' }])
    const form = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => {
        throw thrown
      },
    })
    await form.handleSubmit()
    expect(form.submitError()).toBe(thrown)
    expect(form.fields.title.error()).toBeUndefined()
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

  it('types: the core register has no password or sensitive option', () => {
    const form = useForm({ initialValues: { password: '' }, onSubmit: () => {} })
    // @ts-expect-error — a secret is bound with registerSensitive from @pyreon/form/sensitive
    form.register('password', { type: 'password' })
    // @ts-expect-error — same
    form.register('password', { sensitive: true })
  })

  it('unregisterField drops every cached binding of the field', () => {
    const form = useForm({ initialValues: { name: '' }, onSubmit: () => {} })
    form.registerField('extra', '')
    const reg = form.register as (f: string, o?: object) => { value?: unknown; checked?: unknown }
    const types = [undefined, { type: 'number' }, { type: 'checkbox' }, { type: 'file' }]
    const before = types.map((o) => reg('extra', o))
    form.unregisterField('extra')
    form.registerField('extra', '')
    types.map((o) => reg('extra', o)).forEach((bag, i) => expect(bag).not.toBe(before[i]))
  })
})

describe('the dev warning for a password typed into a plain register()', () => {
  const passwordInput = (): HTMLInputElement => {
    const el = document.createElement('input')
    el.type = 'password'
    el.value = 'x'

    return el
  }

  it('warns once per field and names registerSensitive', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const form = useForm({ initialValues: { password: '' }, onSubmit: () => {} })
    const { onInput } = form.register('password')
    onInput({ target: passwordInput() } as unknown as Event)
    onInput({ target: passwordInput() } as unknown as Event)
    const ours = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('<input type="password">'))
    expect(ours).toHaveLength(1)
    expect(ours[0]).toContain('registerSensitive(form, "password")')
    warn.mockRestore()
  })

  it('stays silent for a field bound with registerSensitive', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const form = useForm({ initialValues: { password: '' }, onSubmit: () => {} })
    const { onInput } = registerSensitive(form, 'password')
    onInput({ target: passwordInput() } as unknown as Event)
    expect(form.fields.password.value()).toBe('x')
    expect(warn.mock.calls.some((c) => String(c[0]).includes('<input type="password">'))).toBe(false)
    warn.mockRestore()
  })
})
