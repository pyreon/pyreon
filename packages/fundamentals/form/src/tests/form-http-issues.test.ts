/**
 * form × http: a real `@pyreon/http` 4xx with a `{ issues }` body, thrown out of
 * `onSubmit`, lands on the form's fields through `issues: fieldIssues()` — no
 * glue code, no import between the two packages (`fieldIssuesOf` reads a 4xx
 * `ClientError`'s body structurally). A 5xx is not a validation answer: it
 * stays in `submitError`.
 */
import { createHttp } from '@pyreon/http'
import { mock } from '@pyreon/http/mock'
import { describe, expect, it } from 'vitest'
import { useForm } from '../index'
import { fieldIssues, formError } from '../issues'

const api = (status: number, json: unknown) =>
  createHttp({ use: [mock([{ method: 'POST', path: '/register', status, json }])] })

describe('form × http', () => {
  it('a 422 { issues } body routes onto the fields and the form-level error', async () => {
    const http = api(422, {
      issues: [
        { path: 'email', message: 'Already registered', code: 'taken' },
        { path: '', message: 'Try again later' },
      ],
    })
    const form = useForm({
      initialValues: { email: 'a@b.c', name: 'Ada' },
      issues: fieldIssues({ focus: false }),
      onSubmit: async (values) => {
        await http.post('/register', { json: values }).json()
      },
    })
    await form.handleSubmit()
    expect(form.fields.email.error()).toBe('Already registered')
    expect(form.fields.name.error()).toBeUndefined()
    expect(formError(form)).toBe('Try again later')
    expect(form.submitError()).toBeUndefined()
    expect(form.isSubmitSuccessful()).toBe(false)
  })

  it('a 500 stays a submit error', async () => {
    const http = api(500, { issues: [{ path: 'email', message: 'not a validation answer' }] })
    const form = useForm({
      initialValues: { email: 'a@b.c' },
      issues: fieldIssues({ focus: false }),
      onSubmit: async (values) => {
        await http.post('/register', { json: values }).json()
      },
    })
    await form.handleSubmit().catch(() => {})
    expect(form.fields.email.error()).toBeUndefined()
    expect(form.submitError()).toBeDefined()
  })
})
