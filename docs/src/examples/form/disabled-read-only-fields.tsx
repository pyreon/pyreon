import { useForm } from '@pyreon/form'
import { signal } from '@pyreon/reactivity'

/**
 * Turn on each option for the role, then press Submit and compare the values.
 * A disabled field is left out of them. A read-only field cannot be changed but is still sent.
 */
export default function DisabledReadOnlyFields() {
  const submitted = signal('nothing yet')
  const form = useForm({
    initialValues: { name: 'Ada', role: 'Engineer' },
    onSubmit: (values) => submitted.set(JSON.stringify(values)),
  })
  const role = form.fields.role

  return (
    <form class="col" onSubmit={form.handleSubmit}>
      <div class="row">
        <label class="row">
          <input
            type="checkbox"
            checked={role.disabled()}
            onChange={() => role.disabled.update((on) => !on)}
          />
          Role is disabled
        </label>
        <label class="row">
          <input
            type="checkbox"
            checked={role.readOnly()}
            onChange={() => role.readOnly.update((on) => !on)}
          />
          Role is read-only
        </label>
      </div>
      <label {...form.labelProps('name')}>Name</label>
      <input {...form.register('name')} />
      <label {...form.labelProps('role')}>Role</label>
      <input {...form.register('role')} />
      <div>
        <button type="submit">Submit</button>
      </div>
      <output class="card">Submitted values: {submitted()}</output>
    </form>
  )
}
