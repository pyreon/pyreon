/**
 * `form-field-error-writes`: `FieldState.error` is read-only in 0.60, so direct
 * writes move to the form — `form.fields.x.error.set(v)` → `form.setFieldError('x', v)`
 * and `bindFileField(u, form.fields.x)` → `bindFileField(u, form, 'x')`.
 */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { formFieldErrorWrites } from '../codemods/form-field-error-writes'

const run = (src: string, path = 'a.tsx') => formFieldErrorWrites.transform(src, path)

describe('form-field-error-writes', () => {
  it('rewrites error writes and bindFileField (fixture before/after), idempotently', () => {
    const before = `import { useForm } from '@pyreon/form'
import { createUploader } from '@pyreon/upload'
import { bindFileField as bind } from '@pyreon/upload/form'

const form = useForm({ initialValues: { email: '', 'address.city': '', avatar: null }, onSubmit: () => {} })
form.fields.email.error.set('Taken')
form.fields['address.city'].error.set(undefined)
props.form.fields.email.error.set(msg())
const stop = bind(createUploader({ url: '/u' }), form.fields.avatar, { maxSize: 1 })
const other = { error: signal('') }
other.error.set('kept')
`
    const after = `import { useForm } from '@pyreon/form'
import { createUploader } from '@pyreon/upload'
import { bindFileField as bind } from '@pyreon/upload/form'

const form = useForm({ initialValues: { email: '', 'address.city': '', avatar: null }, onSubmit: () => {} })
form.setFieldError('email', 'Taken')
form.setFieldError('address.city', undefined)
props.form.setFieldError('email', msg())
const stop = bind(createUploader({ url: '/u' }), form, 'avatar', { maxSize: 1 })
const other = { error: signal('') }
other.error.set('kept')
`
    expect(run(before)).toBe(after)
    expect(run(after)).toBeNull()
  })

  it('leaves files that do not import form or upload, and shapes it cannot prove', () => {
    expect(run(`thing.fields.email.error.set('x')`)).toBeNull()
    const src = `import { useForm } from '@pyreon/form'
const f = form.fields.email
f.error.set('x')
form.fields?.email.error.set('y')
form.fields[key].error.set('z')
`
    expect(run(src)).toBeNull()
  })

  it('sees through casts, non-null assertions and parentheses around the field', () => {
    const src = `import type { FieldState } from '@pyreon/form'
import { bindFileField } from '@pyreon/upload/form'
bindFileField(u, form.fields.avatar as never)
bindFileField(u, form.fields.avatar!, opts)
bindFileField(u, (form.fields.avatar satisfies unknown))
;(form.fields.email as FieldState<string>).error.set('x')
`
    expect(run(src)).toBe(`import type { FieldState } from '@pyreon/form'
import { bindFileField } from '@pyreon/upload/form'
bindFileField(u, form, 'avatar')
bindFileField(u, form, 'avatar', opts)
bindFileField(u, form, 'avatar')
;form.setFieldError('email', 'x')
`)
  })

  it('does not touch a bindFileField that is not the upload import', () => {
    const src = `import { useForm } from '@pyreon/form'
import { bindFileField } from './local'
bindFileField(u, form.fields.avatar)
`
    expect(run(src)).toBeNull()
  })

  it('escapes a quote in a field name', () => {
    const src = `import { useForm } from '@pyreon/form'
form.fields["it's"].error.set('x')
`
    expect(run(src)).toContain(`form.setFieldError('it\\'s', 'x')`)
  })

  it('is registered for upgrades crossing 0.60.0', () => {
    expect(CODEMODS).toContain(formFieldErrorWrites)
    expect(selectCodemods('0.59.0', '0.60.0').map((c) => c.id)).toContain('form-field-error-writes')
    expect(selectCodemods('0.60.0', '0.61.0').map((c) => c.id)).not.toContain('form-field-error-writes')
  })
})
