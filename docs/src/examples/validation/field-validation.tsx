import { useForm } from '@pyreon/form'
import { signal } from '@pyreon/reactivity'
import { zodField } from '@pyreon/validation'
import { z } from 'zod'

/**
 * Leave a field empty or type a short password: each message comes from the Zod schema of its
 * field. `zodField` turns a schema into the validator function that `useForm` expects.
 */
export default function FieldValidation() {
  const status = signal('Not sent yet.')
  const form = useForm({
    initialValues: { email: '', password: '' },
    validators: {
      email: zodField(z.email('Enter an email address.')),
      password: zodField(z.string().min(8, 'Use at least 8 characters.')),
    },
    onSubmit: (values) => status.set(`Account for ${values.email} created.`),
  })
  const { email, password } = form.fields

  return (
    <form class="col" noValidate onSubmit={form.handleSubmit} style={{ maxWidth: '320px' }}>
      <label {...form.labelProps('email')}>Email</label>
      <input type="email" {...form.register('email')} />
      <div {...form.errorProps('email')} style={{ color: 'var(--accent)' }}>
        {email.touched() ? email.error() : ''}
      </div>
      <label {...form.labelProps('password')}>Password</label>
      <input type="password" autoComplete="new-password" {...form.register('password')} />
      <div {...form.errorProps('password')} style={{ color: 'var(--accent)' }}>
        {password.touched() ? password.error() : ''}
      </div>
      <div class="row">
        <button type="submit">Create account</button>
        <output class="muted">{status()}</output>
      </div>
    </form>
  )
}
