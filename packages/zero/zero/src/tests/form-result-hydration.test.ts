/**
 * What the visitor typed survives hydration wherever the field is: the page is
 * rendered by the real server after a failed no-JS post, its WHOLE document is
 * loaded, and the app hydrates it with a second copy of the modules (the
 * browser's, where `isServer` is false).
 *
 * The result used to be written inside the first `<Form>` as soon as that form
 * had rendered, so a field that rendered later was missing from it: the server
 * page showed the typed text and hydration deleted it.
 *
 * Bisect: against the old code (the template inside `<Form>`) every case but
 * "inside the form" fails; drop the refcount in `cellFor` and "a later visit"
 * fails. That the result waits for the end of a STREAMED page is tested in
 * `form-echo.test.ts` ("a field that streams in late").
 */
import { Window } from 'happy-dom'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const ID = 'action_hydrate'

/** One copy of the modules: the server's, or (after `vi.resetModules()` with a DOM) the browser's. */
async function load() {
  const core = await import('@pyreon/core')
  const { useForm } = await import('@pyreon/form')
  const { formEcho } = await import('@pyreon/form/echo')
  const { fail, Form, useSubmission } = await import('../actions')
  const { setIssues } = await import('@pyreon/form/issues')
  const { effect, isServer } = await import('@pyreon/reactivity')

  return { ...core, useForm, formEcho, setIssues, effect, fail, Form, useSubmission, isServer }
}

type Modules = Awaited<ReturnType<typeof load>>
type AnyAction = Parameters<Modules['useSubmission']>[0]

const PAGES: Record<string, (m: Modules, action: AnyAction) => () => unknown> = {
  'inside the form': (m, action) => () => {
    const echoed = m.formEcho(fields(m), m.useSubmission(action))

    return m.h('main', null, m.h(m.Form, { action }, m.h('input', echoed('email')), m.h('input', echoed('bio'))))
  },
  'after the form, with a form attribute': (m, action) => () => {
    const echoed = m.formEcho(fields(m), m.useSubmission(action))
    const Outside = () => m.h('input', { form: 'x', ...echoed('bio') })

    return m.h('main', null, m.h(m.Form, { action, id: 'x' }, m.h('input', echoed('email'))), m.h(Outside, null))
  },
  'in a second form on the same action': (m, action) => () => {
    const sub = m.useSubmission(action)
    const Second = () => m.h(m.Form, { action }, m.h('input', m.formEcho(fields(m), sub)('bio')))

    return m.h('main', null, m.h(m.Form, { action }, m.h('input', m.formEcho(fields(m), sub)('email'))), m.h(Second, null))
  },
  'in a plain <form method="post">': (m, action) => () => {
    const echoed = m.formEcho(fields(m), m.useSubmission(action))

    return m.h('main', null, m.h('form', { method: 'post' }, m.h('input', echoed('email')), m.h('input', echoed('bio'))))
  },
}

const fields = (m: Modules) => m.useForm({ initialValues: { email: '', bio: '' }, onSubmit: () => {} })

const DOM_GLOBALS = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'Event', 'CSS', 'MutationObserver', 'location']

/** The answer to a failed no-JS post of `email` and `bio`, from `createServer`. */
async function serverPage(page: (typeof PAGES)[string], mode: 'string' | 'stream' = 'string'): Promise<string> {
  vi.resetModules()
  const m = await load()
  expect(m.isServer).toBe(true)
  const { _defineActionWithId } = await import('../internal')
  const { createServer } = await import('../entry-server')
  const action = _defineActionWithId(ID, async () => m.fail(422, { error: 'no', issues: [{ path: 'email', message: 'Taken' }] }))
  const server = createServer({ routes: [{ path: '/s', component: page(m, action) as never }], config: { ssr: { mode } } })
  const res = await server(
    new Request(`http://localhost/s?_action=${ID}`, {
      method: 'POST',
      body: new URLSearchParams({ email: 'ada@example.com', bio: 'my "bio" & <more>' }),
      headers: { origin: 'http://localhost', 'content-type': 'application/x-www-form-urlencoded' },
    }),
  )
  expect(res.status).toBe(422)
  expect(res.headers.has('content-length')).toBe(false)

  return res.text()
}

/** Loads `html` as the document and switches to the browser's modules. */
async function browser(html: string) {
  const window = new Window({ url: 'http://localhost/s' })
  window.document.write(html)
  for (const name of DOM_GLOBALS) vi.stubGlobal(name, name === 'window' ? window : window[name as never])
  vi.resetModules()
  const m = await load()
  expect(m.isServer).toBe(false)
  const { hydrateRoot, mount } = await import('@pyreon/runtime-dom')

  return { m, hydrateRoot, mount, root: query<HTMLElement>(document, '#app > div') }
}

const shown = () => [...document.querySelectorAll('input')].map((el) => `${el.name}=${el.value}`)
const TYPED = ['email=ada@example.com', 'bio=my "bio" & <more>']

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('hydrating the page after a failed no-JS post keeps what was typed', () => {
  const cases = Object.entries(PAGES).flatMap(([name, page]) => [[name, 'string', page] as const, [name, 'stream', page] as const])
  it.each(cases)('%s (%s)', async (_name, mode, page) => {
    const { m, hydrateRoot, root } = await browser(await serverPage(page, mode))
    expect(shown()).toEqual(TYPED)
    const action = { actionId: ID } as AnyAction
    let status: number | undefined
    const Page = page(m, action)
    const dispose = hydrateRoot(root, m.h((() => {
      status = m.useSubmission(action).status()

      return Page()
    }) as never, null))
    expect(status).toBe(422)
    expect(shown()).toEqual(TYPED)
    dispose()
  })

  it.each(['string', 'stream'] as const)('a password field stays empty, whatever it is called (%s)', async (mode) => {
    const page = (m: Modules, action: AnyAction) => () => {
      const echoed = m.formEcho(fields(m), m.useSubmission(action))

      return m.h('main', null, m.h(m.Form, { action }, m.h('input', echoed('email')), m.h('input', { ...echoed('bio'), type: 'password' })))
    }
    const html = await serverPage(page, mode)
    expect(html).not.toContain('my &quot;bio')
    const { m, hydrateRoot, root } = await browser(html)
    const expected = ['email=ada@example.com', 'bio=']
    expect(shown()).toEqual(expected)
    const dispose = hydrateRoot(root, m.h(page(m, { actionId: ID } as AnyAction) as never, null))
    expect(shown()).toEqual(expected)
    dispose()
  })

  it('the issues the component puts on the form are there after hydration, and stay when the field is left', async () => {
    const page = (m: Modules, action: AnyAction) => () => {
      const sub = m.useSubmission(action)
      const form = fields(m)
      m.effect(() => {
        const result = sub.result() as { issues?: { path: string; message: string }[] } | undefined
        if (result?.issues) m.setIssues(form, result.issues)
      })

      return m.h('main', null, m.h(m.Form, { action }, m.h('input', m.formEcho(form, sub)('email')), m.h('i', null, () => form.fields.email.error())))
    }
    const { m, hydrateRoot, root } = await browser(await serverPage(page))
    expect(document.querySelector('i')!.textContent).toBe('Taken')
    const dispose = hydrateRoot(root, m.h(page(m, { actionId: ID } as AnyAction) as never, null))
    const email = document.querySelector('input')!
    email.dispatchEvent(new window.Event('blur'))
    email.dispatchEvent(new window.Event('focusout', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(document.querySelector('i')!.textContent).toBe('Taken')
    dispose()
  })

  it('a later visit to the page starts empty', async () => {
    const page = PAGES['inside the form']!
    const { m, hydrateRoot, mount, root } = await browser(await serverPage(page))
    const Page = page(m, { actionId: ID } as AnyAction)
    hydrateRoot(root, m.h(Page as never, null))()
    root.replaceChildren()
    const dispose = mount(m.h(Page as never, null), root)
    expect(shown()).toEqual(['email=', 'bio='])
    dispose()
  })
})
