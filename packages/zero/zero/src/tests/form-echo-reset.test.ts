// @vitest-environment happy-dom
/**
 * Signing out and the echo of a failed post without JavaScript: the values the
 * last user typed are the last user's data, so `resetScope('user')` ends them,
 * also for a form that stays on the page (one in the shell, outside
 * `<RouterView>`).
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { _resetBeforeStart } from '@pyreon/reactivity/internal'
import { createRouter, RouterProvider } from '@pyreon/router'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSubmission } from '../actions'
import { _resetSubmissions, Form } from '../form'
import { _actionStub } from '../internal'

const ID = 'action_echo_reset'

/** The page the server renders after a failed post without JavaScript. */
function failedPost(): void {
  const t = document.createElement('template')
  t.setAttribute('data-zero-action-result', ID)
  t.setAttribute('data-value', JSON.stringify({ id: ID, status: 422, data: { ok: false }, echo: { email: 'ada@example.com' } }))
  document.body.appendChild(t)
}

const submission = () => useSubmission(_actionStub(ID))

/** The form of that page, with the posted values in its markup. */
function servedForm(fields: string): HTMLFormElement {
  const host = document.body.appendChild(document.createElement('div'))
  host.innerHTML = `<form method="post" action="?_action=${ID}">${fields}</form>`

  return host.querySelector('form')!
}

const input = (form: HTMLFormElement, name: string) => form.elements.namedItem(name) as HTMLInputElement

const answer = (kind: object, status = 200) =>
  new Response(JSON.stringify(kind), { status, headers: { 'content-type': 'application/json', 'X-Zero-Action-Answer': '1' } })

const submit = (form: HTMLFormElement) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  _resetSubmissions()
})

describe('echo and resetScope', () => {
  it('a form that stays on the page echoes nothing of the last user', async () => {
    failedPost()
    const sub = submission()
    expect(sub.echo('email')).toBe('ada@example.com')
    await resetScope('user', { tabs: false })
    expect(sub.result()).toBeUndefined()
    expect(sub.echo('email')).toBeUndefined()
  })

  it('a form that first runs after the reset does not find them on the page', async () => {
    failedPost()
    await resetScope('user', { tabs: false })
    const sub = submission()
    expect(sub.result()).toBeUndefined()
    expect(sub.echo('email')).toBeUndefined()
  })

  it('a page that loaded after the sign-out keeps what the server put on it', async () => {
    failedPost()
    await _resetBeforeStart()
    expect(submission().echo('email')).toBe('ada@example.com')
  })
})

describe('the posted values in the markup', () => {
  /** The page as the browser starts it: hydrated, showing what was posted. */
  function hydrated(onSuccess = vi.fn()) {
    failedPost()
    const form = servedForm('<input name="email" value="ada@example.com">')
    const App = () => h(Form, { action: _actionStub(ID), onSuccess }, h('input', { name: 'email', value: submission().echo('email') ?? '' }))
    hydrateRoot(form.parentElement!, h(App, null))

    return { form: document.querySelector('form')!, onSuccess }
  }

  it('do not come back when the corrected post succeeds', async () => {
    const { form, onSuccess } = hydrated()
    expect(input(form, 'email').value).toBe('ada@example.com')
    vi.stubGlobal('fetch', async () => answer({ kind: 'data', status: 200, data: {} }))
    input(form, 'email').value = 'ada@corrected.example'
    submit(form)
    expect(input(form, 'email').value).toBe('ada@corrected.example')
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(input(form, 'email').value).toBe('')
  })

  it('stay in the field while the corrected post runs, and when it fails', async () => {
    const { form, onSuccess } = hydrated()
    const fetched = vi.fn(async () => answer({ kind: 'data', status: 422, data: {} }, 422))
    vi.stubGlobal('fetch', fetched)
    submit(form)
    await vi.waitFor(() => expect(fetched).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(input(form, 'email').value).toBe('ada@example.com')
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('are gone after the sign-out, also for the next reset of the form', async () => {
    const { form } = hydrated()
    await resetScope('user', { tabs: false })
    expect(input(form, 'email').value).toBe('')
    expect(input(form, 'email').defaultValue).toBe('')
  })

  it('leave every kind of field of a form that has not run yet, and no other form', async () => {
    failedPost()
    document.querySelector('template')!.setAttribute(
      'data-value',
      JSON.stringify({ id: ID, status: 422, echo: { email: 'ada@example.com', note: 'secret note', plan: 'pro', news: 'yes' } }),
    )
    const form = servedForm(
      '<input name="email" value="ada@example.com"><textarea name="note">secret note</textarea>' +
        '<select name="plan"><option value="free"></option><option value="pro" selected></option></select>' +
        '<input type="checkbox" name="news" value="yes"><input name="amount" value="10">',
    )
    const other = servedForm('<input name="email" value="team@example.com">')
    other.setAttribute('action', '?_action=another')
    await resetScope('user', { tabs: false })
    expect(['email', 'note', 'plan', 'news', 'amount'].map((name) => input(form, name).value)).toEqual(['', '', 'free', 'yes', '10'])
    expect(input(other, 'email').value).toBe('team@example.com')
  })

  it('leave the radio and the tick the server checked, and not the choice while a post runs', async () => {
    failedPost()
    const served = JSON.stringify({ id: ID, status: 422, echo: { plan: 'pro', news: 'yes' } })
    document.querySelector('template')!.setAttribute('data-value', served)
    const form = servedForm(
      '<input type="radio" name="plan" value="free"><input type="radio" name="plan" value="pro" checked><input type="checkbox" name="news" value="yes" checked>',
    )
    const checked = () => [...form.querySelectorAll('input')].map((box) => box.checked)
    const posted = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', () => posted.promise)
    const sent = submission().submit({ plan: 'pro' })
    expect(checked()).toEqual([false, true, true])
    posted.resolve(answer({ kind: 'data', status: 422, data: {} }, 422))
    await sent
    expect(checked()).toEqual([false, true, true])
    await resetScope('user', { tabs: false })
    expect(checked()).toEqual([false, false, false])
    form.reset()
    expect(checked()).toEqual([false, false, false])
  })

  it('leave a form with a field called "reset"', async () => {
    const form = servedForm('<input name="reset" value=""><input name="title">')
    // What a browser does for a field with this name.
    Object.defineProperty(form, 'reset', { value: input(form, 'reset') })
    input(form, 'title').value = 'typed by Ada'
    await resetScope('user', { tabs: false })
    expect(input(form, 'title').value).toBe('')
  })

  it('and what was typed stay on a page that loaded after the sign-out', async () => {
    failedPost()
    const form = servedForm('<input name="email" value="ada@example.com">')
    input(form, 'email').value = 'bob@example.com'
    await _resetBeforeStart()
    expect(input(form, 'email').value).toBe('bob@example.com')
    expect(input(form, 'email').defaultValue).toBe('ada@example.com')
  })
})

describe('a <Form> that stays on the page', () => {
  const mounted = (props: object, router?: ReturnType<typeof createRouter>) => {
    const host = document.body.appendChild(document.createElement('div'))
    const form = h(Form, { action: _actionStub(ID), ...props }, h('input', { name: 'title' }))
    mount(router ? h(RouterProvider, { router }, form) : form, host)

    return host.querySelector('form')!
  }

  it('loses what was typed', async () => {
    const form = mounted({})
    input(form, 'title').value = 'typed by Ada'
    await resetScope('user', { tabs: false })
    expect(input(form, 'title').value).toBe('')
  })

  it('does not call onSuccess when a loader answers after the sign-out', async () => {
    const loader = Promise.withResolvers<void>()
    const router = createRouter({ routes: [{ path: '/', component: () => null }], mode: 'history', url: '/' })
    const revalidate = vi.spyOn(router, 'revalidate').mockReturnValue(loader.promise)
    vi.stubGlobal('fetch', async () => answer({ kind: 'data', status: 200, data: { saved: 'Ada' } }))
    const onSuccess = vi.fn()
    const form = mounted({ onSuccess }, router)
    submit(form)
    await vi.waitFor(() => expect(revalidate).toHaveBeenCalled())
    await resetScope('user', { tabs: false })
    input(form, 'title').value = 'typed by Bob'
    loader.resolve()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(onSuccess).not.toHaveBeenCalled()
    expect(input(form, 'title').value).toBe('typed by Bob')
  })
})
