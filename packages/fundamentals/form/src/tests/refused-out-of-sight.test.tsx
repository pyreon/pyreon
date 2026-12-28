// A submit that is refused because of a field that no element of the page shows: the user pressed the button, and without
// a word from the form nothing would happen.
import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FIELD_ISSUES } from '@pyreon/validation/issues'
import { fieldIssues, formMessage } from '../issues'
import type { FieldIssue, FormState } from '../types'
import { useField, useForm } from '../index'

const FAILED = 'Could not save.'
type Values = { title: string; code: string }
const schema = (values: Values) => ({ title: values.title ? undefined : 'No title', code: values.code ? undefined : 'No code' })

let host: HTMLElement
let unmount: (() => void) | undefined
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  host.remove()
  vi.restoreAllMocks()
})

type Options = Omit<Parameters<typeof useForm<Values>>[0], 'initialValues'>

function show(options: Options, Fields: (props: { form: FormState<Values> }) => VNodeChild): FormState<Values> {
  let form!: FormState<Values>
  const Page = () => {
    form = useForm<Values>({ initialValues: { title: '', code: '' }, ...options })

    return (
      <form onSubmit={form.handleSubmit}>
        <p role="alert">{() => formMessage(form, FAILED)}</p>
        <Fields form={form} />
      </form>
    )
  }
  unmount = mount(<Page />, host)

  return form
}

const message = () => host.querySelector('[role=alert]')!.textContent
const Title = (props: { form: FormState<Values> }) => <input {...props.form.register('title')} />

describe('a field that is not on the page', () => {
  it('the visitor gets the text for a failed submit, the developer the key', async () => {
    const onSubmit = vi.fn()
    const form = show({ schema, onSubmit }, Title)
    form.setFieldValue('title', 'Fix')
    await form.handleSubmit()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(message()).toBe(FAILED)
    expect(String(form.error())).toContain('code — No code')
    expect(warn.mock.calls.flat().join(' ')).toContain('code — No code')

    form.setFieldValue('code', 'A1')
    await form.handleSubmit()
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(message()).toBe('')
    expect(form.error()).toBeUndefined()
  })

  it('says so next to an error that a field shows', async () => {
    const form = show({ schema, onSubmit: () => {} }, Title)
    await form.handleSubmit()
    expect(form.errors()).toEqual({ title: 'No title', code: 'No code' })
    expect(message()).toBe(FAILED)
  })

  it('the same with a validator of the field', async () => {
    const form = show({ validators: { code: (value) => (value ? undefined : 'No code') }, onSubmit: () => {} }, Title)
    await form.handleSubmit()
    expect(message()).toBe(FAILED)
  })

  it('an issue of the server is a text for the visitor', async () => {
    const issue: FieldIssue = { path: 'code', message: 'Taken' }
    const form = show({ issues: fieldIssues(), onSubmit: () => ({ [FIELD_ISSUES]: () => [issue] }) }, Title)
    await form.handleSubmit()
    expect(form.errors().code).toBe('Taken')
    expect(message()).toBe('Taken')
    expect(form.error()).toBeUndefined()
  })

  it('so is an error that onSubmit sets itself', async () => {
    const form = show({ onSubmit: () => form.setFieldError('code', 'Taken') }, Title)
    await form.handleSubmit()
    expect(message()).toBe('Taken')
  })

  it('what the server says about the whole input comes first', async () => {
    const issues: FieldIssue[] = [
      { path: 'code', message: 'Taken' },
      { path: '', message: 'Too many tasks' },
    ]
    const form = show({ issues: fieldIssues(), onSubmit: () => ({ [FIELD_ISSUES]: () => issues }) }, Title)
    await form.handleSubmit()
    expect(form.errors().code).toBe('Taken')
    expect(message()).toBe('Too many tasks')
  })

  it('so does what the schema says about a key without a field', async () => {
    const form = show({ schema: () => ({ code: 'No code', owner: 'No owner' }) as never, onSubmit: () => {} }, Title)
    await form.handleSubmit()
    expect(String(form.error())).toContain('owner')
    expect(message()).toBe(FAILED)
  })

  it('stays silent about a submit that a reset overtook', async () => {
    let done = () => {}
    const form = show({ onSubmit: () => new Promise<void>((resolve) => (done = resolve)) }, Title)
    const submitted = form.handleSubmit()
    await vi.waitFor(() => expect(form.pending()).toBe(true))
    form.reset()
    form.setFieldError('code', 'Taken')
    done()
    await submitted
    expect(message()).toBe('')
  })
})

describe('a field that is on the page says it itself', () => {
  const cases: Record<string, (props: { form: FormState<Values> }) => VNodeChild> = {
    'register()': (props) => <input {...props.form.register('code')} />,
    'errorProps()': (props) => <span {...props.form.errorProps('code')}>{() => props.form.errors().code}</span>,
    'useField()': (props) => {
      const code = useField(props.form, 'code')
      return <b>{() => code.error()}</b>
    },
    'the error of form.fields': (props) => <b>{() => props.form.fields.code.error()}</b>,
  }
  for (const [name, Code] of Object.entries(cases)) {
    it(name, async () => {
      const form = show({ schema, onSubmit: () => {} }, (props) => [<Title form={props.form} />, <Code form={props.form} />])
      form.setFieldValue('title', 'Fix')
      await form.handleSubmit()
      expect(form.errors().code).toBe('No code')
      expect(message()).toBe('')
      expect(form.error()).toBeUndefined()
      expect(warn).not.toHaveBeenCalled()
    })
  }

  it('a form that binds none of its fields is left alone: it shows them in a way of its own', async () => {
    const form = show({ schema, onSubmit: () => {} }, (props) => <b>{() => props.form.errors().code}</b>)
    await form.handleSubmit()
    expect(host.querySelector('b')!.textContent).toBe('No code')
    expect(message()).toBe('')
    expect(form.error()).toBeUndefined()
  })

  it('form.validate() alone is no submit and says nothing', async () => {
    const form = show({ schema, onSubmit: () => {} }, Title)
    expect(await form.validate()).toBe(false)
    expect(message()).toBe('')
  })
})
