/** `resetScope('user')` and a form that stays on the page: nothing of the last user is left, and a late answer brings nothing back. */
import { h } from '@pyreon/core'
import { effect, registerReset, resetScope, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { FIELD_ISSUES } from '@pyreon/validation/issues'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fieldIssues, formMessage, setIssues } from '../issues'
import { useFieldArray } from '../use-field-array'
import { useForm } from '../use-form'

const signOut = () => resetScope('user', { tabs: false })

/** Runs `setup` in a mounted component. */
function mounted<T>(setup: () => T): { made: T; unmount: () => void } {
  let made!: T
  const View = () => {
    made = setup()

    return null
  }
  const unmount = mount(h(View, null), document.createElement('div'))

  return { made, unmount }
}

/** What the app keeps of its user and clears itself. */
function appUser<T>(user: T, nobody: T) {
  const held = signal(user)
  ends.push(registerReset(() => held.set(nobody)))

  return held
}

const ends: (() => void)[] = []

/** A form whose submit waits until the test answers. */
function waiting() {
  const answer = Promise.withResolvers<unknown>()
  const form = useForm({ initialValues: { email: '' }, issues: fieldIssues(), onSubmit: () => answer.promise as Promise<void> })
  form.setFieldValue('email', 'ada@example.com')

  return { form, answer, submitted: form.handleSubmit() }
}

const untouched = (form: ReturnType<typeof waiting>['form']) => {
  expect(form.values()).toEqual({ email: '' })
  expect(form.errors()).toEqual({})
  expect(form.fields.email.touched()).toBe(false)
  expect(form.error()).toBeUndefined()
  expect(form.pending()).toBe(false)
  expect(form.isSubmitSuccessful()).toBe(false)
  expect(form.submitCount()).toBe(0)
  expect(formMessage(form, 'Failed')).toBeUndefined()
}

afterEach(() => {
  for (const end of ends.splice(0)) end()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("resetScope('user') and a form that stays on the page", () => {
  it('clears what was typed, the errors and the message', async () => {
    const form = useForm({ initialValues: { email: '' }, onSubmit: () => {} })
    const seen: string[] = []
    effect(() => void seen.push(form.fields.email.value()))
    form.setFieldValue('email', 'ada@example.com')
    form.fields.email.setTouched()
    setIssues(form, [{ path: 'email', message: 'Taken' }, { path: '', message: 'Not saved' }])
    await signOut()
    untouched(form)
    expect(seen).toEqual(['', 'ada@example.com', ''])
  })

  it('goes back to the values the form was made with, not to the ones loaded for the last user', async () => {
    const form = useForm<Record<string, unknown>>({ initialValues: { email: '' }, onSubmit: () => {} })
    form.registerField('phone', '')
    form.reset({ email: 'ada@example.com', phone: '123' })
    await signOut()
    expect(form.values()).toEqual({ email: '', phone: '' })
    form.reset()
    expect(form.values()).toEqual({ email: '', phone: '' })
    expect(form.isDirty()).toBe(false)
  })

  it('takes values from an accessor as they are after the sign-out', async () => {
    const email = signal('ada@example.com')
    const form = useForm({ initialValues: () => ({ email: email() }), onSubmit: () => {} })
    form.setFieldValue('email', 'typed')
    email.set('')
    form.setFieldValue('email', 'typed again')
    await signOut()
    expect(form.values()).toEqual({ email: '' })
  })

  it.each([
    ['succeeds', (answer: PromiseWithResolvers<unknown>) => answer.resolve(undefined)],
    ['fails', (answer: PromiseWithResolvers<unknown>) => answer.reject(new Error('refused'))],
    ['returns field issues', (answer: PromiseWithResolvers<unknown>) => answer.resolve({ [FIELD_ISSUES]: () => [{ path: ['email'], message: 'Taken' }] })],
  ])('a submit still running writes nothing when it %s', async (_how, settle) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { form, answer, submitted } = waiting()
    await vi.waitFor(() => expect(form.pending()).toBe(true))
    await signOut()
    untouched(form)
    settle(answer)
    await submitted
    untouched(form)
  })

  it('does not ask the accessor of a form that is gone', async () => {
    const user = appUser<{ name: string } | null>({ name: 'Ada' }, null)
    const initialValues = vi.fn(() => ({ name: user()!.name }))
    const { unmount } = mounted(() => useForm({ initialValues, onSubmit: () => {} }))
    unmount()
    initialValues.mockClear()
    await signOut()
    expect(user()).toBeNull()
    expect(initialValues).not.toHaveBeenCalled()
  })

  it('does not fail for a form that leaves because the user is gone', async () => {
    const user = appUser<{ name: string } | null>({ name: 'Ada' }, null)
    const Page = () => {
      const form = useForm({ initialValues: () => ({ name: user()!.name }), onSubmit: () => {} })

      return h('input', form.register('name') as never)
    }
    const host = document.createElement('div')
    const unmount = mount(
      h('div', null, () => (user() ? h(Page, null) : 'nobody')),
      host,
    )
    await signOut()
    expect(host.textContent).toBe('nobody')
    unmount()
  })

  it('is blank where the accessor names a field no longer, and keeps what a registered field was made with', async () => {
    const profile = appUser<Record<string, unknown>>({ name: 'Ada', news: true, tags: ['a'], age: 36 }, {})
    const form = useForm({ initialValues: () => profile(), onSubmit: () => {} })
    form.registerField('country', 'CZ')
    form.setFieldValue('name', 'Ada L')
    form.setFieldValue('country', 'DE')
    await signOut()
    expect(form.values()).toEqual({ name: '', news: false, tags: [], age: undefined, country: 'CZ' })
    expect(form.isDirty()).toBe(false)
  })

  it('asks an accessor that is not reactive after everything else is cleared', async () => {
    const name = appUser('Ada', '')
    const { made: form, unmount } = mounted(() => useForm({ initialValues: () => ({ name: name.peek() }), onSubmit: () => {} }))
    // Already while an async reset still runs, not only at the end.
    const finish = Promise.withResolvers<void>()
    ends.push(registerReset(() => finish.promise))
    const done = signOut()
    await vi.waitFor(() => expect(form.values()).toEqual({ name: '' }))
    finish.resolve()
    await done
    expect(form.values()).toEqual({ name: '' })
    unmount()
  })

  it('looks again when the app has cleared its user in an async reset', async () => {
    const profile = signal<Record<string, string> | null>({ name: 'Ada' })
    ends.push(
      registerReset(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        profile.set(null)
      }),
    )
    const { made: form, unmount } = mounted(() => useForm({ initialValues: () => profile() as Record<string, string>, onSubmit: () => {} }))
    await signOut()
    expect(form.values()).toEqual({ name: '' })
    unmount()
  })

  it('keeps what the next user types during the async resets', async () => {
    const finish = Promise.withResolvers<void>()
    ends.push(registerReset(() => finish.promise))
    const form = useForm({ initialValues: () => ({ name: '' }), onSubmit: () => {} })
    form.setFieldValue('name', 'Ada')
    const done = signOut()
    await vi.waitFor(() => expect(form.values()).toEqual({ name: '' }))
    form.setFieldValue('name', 'Bob')
    finish.resolve()
    await done
    expect(form.values()).toEqual({ name: 'Bob' })
  })

  it.each(['in a component', 'outside one'])('a field array made %s is back at its first rows, under new keys', async (where) => {
    const make = () => useFieldArray(['first'])
    const { made: list, unmount } = where === 'outside one' ? { made: make(), unmount: () => {} } : mounted(make)
    const before = list.items.peek()[0]!.key
    list.update(0, 'Emma')
    list.append('Olivia')
    await signOut()
    expect(list.values()).toEqual(['first'])
    expect(list.items.peek()[0]!.key).not.toBe(before)
    unmount()
  })

  it('does not wait for a validator of the last user', async () => {
    const answer = Promise.withResolvers<string>()
    const form = useForm({ initialValues: { name: '' }, validators: { name: () => answer.promise }, onSubmit: () => {} })
    form.setFieldValue('name', 'ada')
    const submitted = form.handleSubmit()
    await vi.waitFor(() => expect(form.isValidating()).toBe(true))
    await signOut()
    expect(form.isValidating()).toBe(false)
    answer.resolve('Taken')
    await submitted
    expect(form.errors()).toEqual({})
    expect(form.isValidating()).toBe(false)
  })
})

describe('what the page shows after a sign-out', () => {
  it('is what the fields hold, also where no field was told of the text', async () => {
    const View = () => {
      const form = useForm({ initialValues: { name: '', news: false, city: 'Brno', age: null as number | null }, onSubmit: () => {} })

      return [
        h('input', { id: 'name', ...form.register('name') } as never),
        h('input', { type: 'checkbox', ...form.register('news', { type: 'checkbox' }) } as never),
        h('input', { id: 'city', ...form.register('city') } as never),
        h('input', { id: 'age', ...form.register('age', { type: 'number' }) } as never),
      ]
    }
    const host = document.body.appendChild(document.createElement('div'))
    const unmount = mount(h(View, null), host)
    const [name, news, city, age] = host.querySelectorAll('input')
    // As when the browser brings a page back: no event.
    name!.value = 'Ada'
    news!.checked = true
    age!.value = '36'
    await signOut()
    expect([name!.value, news!.checked, city!.value, age!.value]).toEqual(['', false, 'Brno', ''])
    unmount()
    host.remove()
  })
})

describe('a file input follows its field', () => {
  const file = { length: 1, 0: new File(['x'], 'passport.pdf') } as unknown as FileList

  function chosen() {
    const form = useForm({ initialValues: { doc: null as FileList | null }, onSubmit: () => {} })
    const input = { files: file }
    form.register('doc', { type: 'file' }).onInput({ target: input } as never)

    return { form, input }
  }

  it.each([
    ['the sign-out', () => signOut()],
    ['reset()', (form: ReturnType<typeof chosen>['form']) => form.reset()],
    ['setFieldValue(null)', (form: ReturnType<typeof chosen>['form']) => form.setFieldValue('doc', null)],
  ])('%s empties both', async (_how, empty) => {
    const { form, input } = chosen()
    expect(form.values().doc).toBe(file)
    expect(input.files).toBe(file)
    await empty(form)
    expect(form.values().doc).toBeNull()
    expect(input.files).toHaveLength(0)
    expect(file).toHaveLength(1)
  })

  it('a sign-out works where no list can be made (jsdom)', async () => {
    vi.stubGlobal('DataTransfer', undefined)
    const View = () => {
      const form = useForm({ initialValues: { doc: null as FileList | null }, onSubmit: () => {} })

      return h('input', { type: 'file', ...form.register('doc', { type: 'file' }) } as never)
    }
    const host = document.body.appendChild(document.createElement('div'))
    const unmount = mount(h(View, null), host)
    await expect(signOut()).resolves.toBeUndefined()
    unmount()
    host.remove()
    const { form, input } = chosen()
    form.reset()
    expect(input).toMatchObject({ value: '' })
  })
})
