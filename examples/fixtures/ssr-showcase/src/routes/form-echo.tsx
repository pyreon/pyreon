/**
 * Echo after a failed form post — `formEcho(form, useSubmission(action))`
 * from `@pyreon/form/echo`. Without JavaScript, a rejected post re-renders
 * the page with the typed values back in the fields bound through the binder; the password field always comes back empty, and the page HTML never
 * contains it. Driven by `e2e/ssr-node.spec.ts`.
 */
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'
import { registerSensitive } from '@pyreon/form/sensitive'
import { defineAction, fail, Form, useSubmission } from '@pyreon/zero/actions'

export const action = defineAction(async ({ formData }) => {
  const email = String(formData?.get('email') ?? '')
  const password = String(formData?.get('password') ?? '')
  if (!email.includes('@')) return fail(422, { error: 'Invalid input', issues: [{ path: 'email', message: 'Enter an email address' }] })
  if (password.length < 8) return fail(422, { error: 'Invalid input', issues: [{ path: 'password', message: 'At least 8 characters' }] })
  return { welcome: email }
})

export default function FormEchoPage() {
  const sub = useSubmission(action)
  const form = useForm({
    initialValues: { email: '', bio: '', plan: 'free', password: '' },
    onSubmit: () => {},
  })
  const echoed = formEcho(form, sub)
  const issue = (name: string) => () => {
    const r = sub.result()
    return r && 'issues' in r ? (r.issues.find((i) => i.path === name)?.message ?? '') : ''
  }
  return (
    <div data-testid="echo-page">
      <h1>Echo</h1>
      <Form action={action} data-testid="echo-form">
        <input {...echoed('email')} data-testid="email" />
        <p data-testid="email-error">{issue('email')}</p>
        <textarea {...echoed('bio')} data-testid="bio" />
        <select {...echoed('plan')} data-testid="plan">
          <option value="free">Free</option>
          <option value="pro">Pro</option>
        </select>
        <input {...registerSensitive(form, 'password')} data-testid="password" />
        <p data-testid="password-error">{issue('password')}</p>
        <button type="submit" data-testid="send">Send</button>
      </Form>
      <p data-testid="welcome">{() => (sub.result() as { welcome?: string } | undefined)?.welcome ?? 'none'}</p>
    </div>
  )
}
