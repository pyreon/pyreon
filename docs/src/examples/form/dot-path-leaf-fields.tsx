import { Form, nestValues, useField, useForm } from '@pyreon/form'
import { signal } from '@pyreon/reactivity'

function TextField(props: { name: string; label: string }) {
  const field = useField<string>(props.name)

  return (
    <div class="col" style={{ gap: '4px' }}>
      <label {...field.labelProps()}>{props.label}</label>
      <input {...field.register()} />
      <div {...field.errorProps()} style={{ minHeight: '1.5em', color: 'var(--accent)' }}>
        {field.showError() ? field.error() : ''}
      </div>
    </div>
  )
}

/**
 * `address.city` and `address.zip` are fields like any other, each with its own error.
 * On submit, `nestValues` turns the flat values into the nested object an API expects.
 */
export default function DotPathLeafFields() {
  const payload = signal('')
  const form = useForm({
    initialValues: { name: '', 'address.city': '', 'address.zip': '' },
    validators: {
      name: (value) => (value ? undefined : 'Enter a name.'),
      'address.city': (value) => (value ? undefined : 'Enter a city.'),
      'address.zip': (value) => (/^\d{5}$/.test(value) ? undefined : 'A ZIP code has 5 digits.'),
    },
    onSubmit: (values) => payload.set(JSON.stringify(nestValues(values), null, 2)),
  })

  return (
    <Form of={form} class="col">
      <TextField name="name" label="Name" />
      <TextField name="address.city" label="City" />
      <TextField name="address.zip" label="ZIP code" />
      <div>
        <button type="submit">Save</button>
      </div>
      <pre class="example-log">{payload() || 'The payload appears here.'}</pre>
    </Form>
  )
}
