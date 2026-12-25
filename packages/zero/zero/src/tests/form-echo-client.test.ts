// @vitest-environment happy-dom
/**
 * Echo in the browser: the hydration pass reads the server's template, so an
 * echoed field starts with the value the server rendered (no hydration
 * mismatch, no flash of an empty field). Nothing else is echoed, and the echo
 * ends with the next submission or `reset()`, or once the last component using
 * the submission unmounts (a later client navigation back starts empty).
 */
import { h } from '@pyreon/core'
import { useForm } from '@pyreon/form'
import { formEcho } from '@pyreon/form/echo'
import { mount } from '@pyreon/runtime-dom'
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
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com', nick: 'x' } })
    const { form, echoed } = signupForm()
    echoed('email')
    form.register('nick')
    form.register('password')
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

  it('reset() ends the echo', () => {
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com' } })
    const { sub } = signupForm()
    expect(sub.echo('email')).toBe('ada@example.com')
    sub.reset()
    expect(sub.echo('email')).toBeUndefined()
  })

  it('ends when the last component using the submission unmounts, not before', () => {
    serverTemplate({ id: ID, status: 422, echo: { email: 'ada@example.com' } })
    const seen: (string | undefined)[] = []
    const Page = () => {
      const { form, echoed } = signupForm()
      echoed('email')
      seen.push(form.fields.email.value())

      return null
    }
    const mountPage = () => mount(h(Page, null), document.body.appendChild(document.createElement('div')))
    const first = mountPage()
    const second = mountPage()
    first()
    const third = mountPage()
    second()
    third()
    const back = mountPage()
    expect(seen).toEqual(['ada@example.com', 'ada@example.com', 'ada@example.com', ''])
    back()
  })
})
