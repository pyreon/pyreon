// @vitest-environment happy-dom
/**
 * Echo in the browser: the hydration pass reads the server's template, so an
 * echoed field starts with the value the server rendered (no hydration
 * mismatch, no flash of an empty field). Nothing else is echoed, and the echo
 * ends with the next submission or `reset()`, or once the server's template is
 * gone (a later client navigation to the page).
 */
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'
import { registerSensitive } from '@pyreon/form/sensitive'
import { afterEach, describe, expect, it } from 'vitest'
import { useSubmission } from '../actions'
import { _resetSubmissions } from '../form'
import { _actionStub } from '../internal'

const ID = 'action_echo_client'

function serverTemplate(snapshot: Record<string, unknown>): void {
  const t = document.createElement('template')
  t.setAttribute('data-zero-action-result', ID)
  t.setAttribute('data-value', JSON.stringify(snapshot))
  document.body.appendChild(t)
}

function signupForm() {
  const sub = useSubmission(_actionStub(ID))
  const form = useForm({ initialValues: { email: '', nick: '', password: '' }, onSubmit: () => {} })
  return { sub, form, echoed: formEcho(form, sub) }
}

afterEach(() => {
  document.body.innerHTML = ''
  _resetSubmissions()
})

describe('echo on hydration', () => {
  it('a field bound through formEcho starts from the server template; others do not', () => {
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com', nick: 'x', password: 'y' } })
    const { form, echoed } = signupForm()
    echoed('email')
    form.register('nick')
    registerSensitive(form, 'password')
    echoed('password')
    expect(form.fields.email.value()).toBe('ada@example.com')
    expect(form.fields.nick.value()).toBe('')
    expect(form.fields.password.value()).toBe('')
  })

  it('a successful snapshot, a non-string value or no template echoes nothing', () => {
    serverTemplate({ id: ID, status: 200, echo: { email: 'ada@example.com' } })
    expect(signupForm().sub.echo('email')).toBeUndefined()
    document.body.innerHTML = ''
    _resetSubmissions()
    serverTemplate({ id: ID, status: 422, echo: { email: 42 } })
    expect(signupForm().sub.echo('email')).toBeUndefined()
    document.body.innerHTML = ''
    _resetSubmissions()
    expect(signupForm().sub.echo('email')).toBeUndefined()
  })

  it('reset() ends the echo; so does the template leaving the document', () => {
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com' } })
    const { sub } = signupForm()
    expect(sub.echo('email')).toBe('ada@example.com')
    document.body.innerHTML = ''
    expect(sub.echo('email')).toBeUndefined()
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com' } })
    sub.reset()
    expect(sub.echo('email')).toBeUndefined()
  })
})
