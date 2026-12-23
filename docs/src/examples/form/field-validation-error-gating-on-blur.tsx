import { useForm } from '@pyreon/form'
import { signal } from '@pyreon/reactivity'

/**
 * Type a few letters: no error yet. Leave the field with Tab and the error appears.
 * Submit shows the errors too, and moves the focus to the first field that has one.
 */
export default function FieldValidationErrorGatingOnBlur() {
  const sentTo = signal('')
  const form = useForm({
    initialValues: { email: '' },
    validators: {
      email: (value) => {
        if (!value) return 'Enter your email address.'
        return value.includes('@') ? undefined : 'An email address has an @.'
      },
    },
    onSubmit: (values) => sentTo.set(values.email),
  })
  const email = form.fields.email

  return (
    <form class="col" noValidate onSubmit={form.handleSubmit}>
      <label {...form.labelProps('email')}>Email</label>
      <div class="row">
        <input type="email" {...form.register('email')} />
        <button type="submit">Subscribe</button>
      </div>
      <div {...form.errorProps('email')} style={{ minHeight: '1.5em', color: 'var(--accent)' }}>
        {email.touched() ? email.error() : ''}
      </div>
      <output class="muted">
        {sentTo() ? `We will write to ${sentTo()}.` : 'Not subscribed yet.'}
      </output>
    </form>
  )
}
