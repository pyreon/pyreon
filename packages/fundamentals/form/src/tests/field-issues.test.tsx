/**
 * `@pyreon/form/issues` consumes the stack's one issue shape (`FieldIssue`
 * from `@pyreon/validation`): `setIssues`, `formMessage`, `formatIssue`, and the
 * `issues: fieldIssues()` option that routes what `onSubmit` throws or returns.
 * The core: `FieldState.error` is read-only, and the core alone knows no carriers.
 *
 * ALONE: the carriers below are plain values implementing the protocol (no
 * http / zero import). A thrown `@pyreon/validate` `ValidationError` (a
 * devDependency this package already has) is NOT a carrier.
 */
import { s } from '@pyreon/validate'
import type { FieldIssue } from '@pyreon/validation'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import type { ReadonlySignal } from '@pyreon/reactivity'
import { effect } from '@pyreon/reactivity'
import type { FieldError } from '../index'
import { useForm } from '../index'
import { fieldIssues, formMessage, setIssues } from '../issues'

/** The app's text for a submit that broke. */
const FAILED = 'Could not save'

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
    expect(formMessage(form, FAILED)).toBeUndefined()
    expect(document.activeElement).toBe(titleEl)
  })

  it('an issue matching no field (path "" or an unknown name) is the message of the form, until setIssues(form, [])', () => {
    const form = useForm({ initialValues: { email: '' }, onSubmit: () => {} })
    setIssues(form, [issue('', 'Wrong email or password'), issue('nope', 'never shown')])
    expect(formMessage(form, FAILED)).toBe('Wrong email or password')
    expect(form.isValid()).toBe(true)
    setIssues(form, [])
    expect(formMessage(form, FAILED)).toBeUndefined()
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
  // A parseOrThrow that failed on RESPONSE data must not land on the user's
  // fields: a thrown ValidationError is a error.
  it('a thrown @pyreon/validate ValidationError is an `error`, not field errors', async () => {
    const schema = s.object({ title: s.string().min(3) })
    const form = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: (values) => {
        schema.parseOrThrow(values)
      },
    })
    await form.handleSubmit()
    expect(form.fields.title.error()).toBeUndefined()
    expect(form.error()).toBeInstanceOf(Error)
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
    expect(formMessage(b, FAILED)).toBe('Try later')
    expect(b.isSubmitSuccessful()).toBe(false)
  })

  // Only an explicit carrier counts (`fieldIssuesOf`): a plain `{ issues }`,
  // thrown or returned, is never routed.
  it('a plain { issues }, thrown or RETURNED, is not routed', async () => {
    const thrown = { issues: [{ path: 'title', message: 'Taken' }] }
    const a = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => {
        throw thrown
      },
    })
    await a.handleSubmit()
    expect(a.fields.title.error()).toBeUndefined()
    expect(a.error()).toBe(thrown)
    // A list of tickets is data, not a validation answer.
    const tickets = { issues: [{ path: '', message: 'Crash on start' }] }
    const b = useForm({ initialValues: { title: 'x' }, issues: fieldIssues(), onSubmit: async () => tickets })
    await b.handleSubmit()
    expect(formMessage(b, FAILED)).toBeUndefined()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('any other throw is still `error`; any other return is a success', async () => {
    const boom = new Error('boom')
    const a = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => {
        throw boom
      },
    })
    await a.handleSubmit()
    expect(a.error()).toBe(boom)
    const b = useForm({ initialValues: { title: 'x' }, issues: fieldIssues(), onSubmit: () => ({ id: 1 }) })
    await b.handleSubmit()
    expect(b.isSubmitSuccessful()).toBe(true)
  })

  it('formMessage never leaves a failed submit without a text', async () => {
    let outcome: () => unknown = () => undefined
    const form = useForm({ initialValues: { title: 'x' }, issues: fieldIssues(), onSubmit: async () => outcome() })
    const shown: (string | undefined)[] = []
    const watching = effect(() => {
      shown.push(formMessage(form, FAILED))
    })
    const submit = async (next: () => unknown) => {
      outcome = next
      await form.handleSubmit()

      return formMessage(form, FAILED)
    }

    expect(formMessage(form, FAILED)).toBeUndefined()
    const broken = new TypeError('connect ECONNREFUSED 10.0.0.7:5432')
    expect(await submit(() => Promise.reject(broken))).toBe(FAILED)
    expect(await submit(() => carrierOf([{ path: '', message: 'Wrong password' }]))).toBe('Wrong password')
    // An issue on a field is shown there.
    expect(await submit(() => carrierOf([{ path: 'title', message: 'Taken' }]))).toBeUndefined()
    // An issue without a text, and a rejection without a reason.
    expect(await submit(() => carrierOf([{ path: '', message: '' }]))).toBe(FAILED)
    expect(await submit(() => Promise.reject())).toBe(FAILED)
    expect(await submit(() => undefined)).toBeUndefined()
    // Reactive for both sources, and the raw error is never the text.
    expect(shown).toContain(FAILED)
    expect(shown).toContain('Wrong password')
    expect(shown.join()).not.toContain('ECONNREFUSED')
    watching.dispose()

    form.error.set(broken)
    expect(formMessage(form, (error) => (error === broken ? 'Offline?' : 'Other'))).toBe('Offline?')
  })

  it('the text for a broken submit is required', () => {
    const form = useForm({ initialValues: { title: 'x' }, onSubmit: () => {} })
    // @ts-expect-error without it a lost connection would show nothing
    expect(formMessage(form)).toBeUndefined()
  })

  it('the next submit clears the message of the form', async () => {
    let fail = true
    const form = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => (fail ? carrierOf([{ path: '', message: 'Nope' }]) : undefined),
    })
    await form.handleSubmit()
    expect(formMessage(form, FAILED)).toBe('Nope')
    fail = false
    await form.handleSubmit()
    expect(formMessage(form, FAILED)).toBeUndefined()
  })

  // The slot used to be tied to `submitCount`, which `reset()` sets back to 0.
  it('an old message of the form never comes back: failed submit, reset(), successful submit', async () => {
    let fail = true
    const form = useForm({
      initialValues: { title: 'x' },
      issues: fieldIssues(),
      onSubmit: () => (fail ? carrierOf([{ path: '', message: 'Wrong password' }]) : undefined),
    })
    await form.handleSubmit()
    expect(formMessage(form, FAILED)).toBe('Wrong password')
    form.reset(undefined, { keepErrors: true })
    expect(formMessage(form, FAILED)).toBe('Wrong password')
    form.reset()
    expect(formMessage(form, FAILED)).toBeUndefined()
    fail = false
    await form.handleSubmit()
    expect(form.isSubmitSuccessful()).toBe(true)
    expect(formMessage(form, FAILED)).toBeUndefined()
  })

  it('moves focus as the form says (focusOnError), unless the option names it', async () => {
    const focused = async (focusOnError: boolean | undefined, focus: boolean | undefined) => {
      const form = useForm({
        initialValues: { title: 'x' },
        ...(focusOnError === undefined ? {} : { focusOnError }),
        issues: fieldIssues({ focus }),
        onSubmit: () => carrierOf([{ path: 'title', message: 'Taken' }]),
      })
      const el = document.body.appendChild(document.createElement('input'))
      el.id = form.register('title').id
      await form.handleSubmit()

      return document.activeElement === el
    }
    expect(await focused(undefined, undefined)).toBe(true)
    expect(await focused(false, undefined)).toBe(false)
    expect(await focused(false, true)).toBe(true)
    expect(await focused(true, false)).toBe(false)
  })

  it('without the option the core knows no carriers: a thrown carrier is an `error`', async () => {
    const thrown = carrierOf([{ path: 'title', message: 'Taken' }])
    const form = useForm({
      initialValues: { title: 'x' },
      onSubmit: () => {
        throw thrown
      },
    })
    await form.handleSubmit()
    expect(form.error()).toBe(thrown)
    expect(form.fields.title.error()).toBeUndefined()
  })
})

describe('FieldState.error is read-only', () => {
  it('has no set at runtime or in the type; setFieldError writes it', () => {
    const form = useForm({ initialValues: { title: '' }, onSubmit: () => {} })
    const error = form.fields.title.error
    expectTypeOf(error).toEqualTypeOf<ReadonlySignal<FieldError>>()
    expect('set' in error).toBe(false)
    // @ts-expect-error — the form owns a field's error
    expect(() => error.set('x')).toThrow(TypeError)
    form.setFieldError('title', 'Required')
    expect(error()).toBe('Required')
  })
})

describe('register', () => {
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
