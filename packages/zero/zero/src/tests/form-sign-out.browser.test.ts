/**
 * What the browser itself does to a form at a sign-out: a native reset goes back
 * to the markup, whatever a bound field holds, and text can be in an input
 * without any event.
 */
import { h } from '@pyreon/core'
import type { FormState } from '@pyreon/form'
import { useForm } from '@pyreon/form'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { _resetSubmissions, Form } from '../form'
import { _actionStub } from '../internal'

const ID = 'action_sign_out'
const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
  document.body.innerHTML = ''
  _resetSubmissions()
})

const signOut = () => resetScope('user', { tabs: false })
const posted = (form: HTMLFormElement) => Object.fromEntries(new FormData(form))

describe('a sign-out and the fields of a form that stays on the page', () => {
  it('a real post sends what the fields hold', async () => {
    let form!: FormState<{ color: string; email: string }>
    const View = () => {
      form = useForm({ initialValues: { color: 'red', email: '' }, onSubmit: () => {} })
      const options = ['', 'red', 'blue'].map((value) => h('option', { value }, value))

      return h(
        Form,
        { action: _actionStub(ID) },
        h('select', { ...form.register('color'), name: 'color' } as never, ...options),
        h('input', { ...form.register('email'), name: 'email' } as never),
      )
    }
    const host = document.body.appendChild(document.createElement('div'))
    ends.push(mount(h(View, null), host))
    const element = host.querySelector('form')!
    expect(posted(element)).toEqual({ color: 'red', email: '' })
    // As when the browser brings a page back: no event.
    host.querySelector('input')!.value = 'ada@example.com'
    await signOut()
    expect(form.values()).toEqual({ color: 'red', email: '' })
    expect(posted(element)).toEqual({ color: 'red', email: '' })
  })

  it('a preset select bound without register() keeps its value too', async () => {
    const View = () => {
      const form = useForm({ initialValues: { color: 'red' }, onSubmit: () => {} })
      const options = ['', 'red', 'blue'].map((value) => h('option', { value }, value))

      return h(Form, { action: _actionStub(ID) }, h('select', { name: 'color', value: () => form.fields.color.value() }, ...options))
    }
    const host = document.body.appendChild(document.createElement('div'))
    ends.push(mount(h(View, null), host))
    const element = host.querySelector('form')!
    expect(posted(element)).toEqual({ color: 'red' })
    await signOut()
    expect(posted(element)).toEqual({ color: 'red' })
  })

  it('the radio and the tick of the last failed post are gone, also after the next reset', async () => {
    document.body.innerHTML =
      `<template data-zero-action-result="${ID}"></template><form method="post" action="?_action=${ID}">` +
      '<input type="radio" name="plan" value="free"><input type="radio" name="plan" value="pro" checked>' +
      '<input type="checkbox" name="news" checked><select name="size"><option></option><option selected>XL</option></select></form>'
    const echo = { plan: 'pro', news: 'on', size: 'XL' }
    document.querySelector('template')!.setAttribute('data-value', JSON.stringify({ id: ID, status: 422, echo }))
    const element = document.querySelector('form')!
    expect(posted(element)).toEqual({ plan: 'pro', news: 'on', size: 'XL' })
    await signOut()
    expect(posted(element)).toEqual({ size: '' })
    element.reset()
    expect(posted(element)).toEqual({ size: '' })
  })
})
