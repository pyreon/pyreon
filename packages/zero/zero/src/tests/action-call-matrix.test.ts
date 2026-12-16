// @vitest-environment happy-dom
/**
 * #5136: every browser caller of a server action ends the way the action's
 * declared type says. Before the fix the direct call (`await createPost(input)`)
 * threw on any non-2xx answer, so a `fail()` (a schema's 422 included) came
 * back as `Error(body.error)` with the field errors dropped, while the same
 * call on the server returned the failure.
 *
 * Callers: the direct call (the client stub the plugin emits), `useSubmission`
 * and the enhanced `<Form>`. Each request goes through a real `createServer`
 * pipeline (`fetch` is routed into it, following redirects the way a browser
 * fetch does). The handler rows are shared with `action-call-server.test.ts`.
 */
import { h } from '@pyreon/core'
import type { Router } from '@pyreon/router'
import { redirect, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { Form, isActionFailure, useSubmission } from '../actions'
import { createServer } from '../entry-server'
import { _actionStub, _defineActionWithId, _resetActions } from '../internal'
import { handlerCases } from './action-call-cases'
import type { Expected, HandlerCase } from './action-call-cases'

const ORIGIN = 'http://localhost'

/** What app middleware in front of the action does for the current test. */
let gate: Middleware = () => undefined
let offline = false

const server = createServer({
  routes: [
    { path: '/', component: () => h('p', null, 'home') },
    { path: '*', component: () => h('p', null, 'not found') },
  ],
  config: { mode: 'ssr', ssr: { mode: 'string' } },
  middleware: [(ctx) => gate(ctx)],
})

/** A browser `fetch` into the server above: same-origin, redirects followed (302/303 → GET). */
async function serverFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (offline) throw new TypeError('Failed to fetch')
  let url = new URL(String(input), `${ORIGIN}/`)
  let req = new Request(url, init)
  let redirected = false
  for (let hop = 0; hop < 5; hop++) {
    const res = await server(req)
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location !== null) {
      url = new URL(location, url)
      req = new Request(url, { headers: init?.headers ?? {} })
      redirected = true
      continue
    }
    if (redirected) {
      Object.defineProperty(res, 'redirected', { value: true })
      Object.defineProperty(res, 'url', { value: url.href })
    }

    return res
  }
  throw new TypeError('Too many redirects')
}

let router: { push: ReturnType<typeof vi.fn>; revalidate: ReturnType<typeof vi.fn>; invalidateLoader: ReturnType<typeof vi.fn> }
let assign: ReturnType<typeof vi.fn>
let errorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  gate = () => undefined
  offline = false
  vi.stubGlobal('fetch', vi.fn(serverFetch))
  assign = vi.fn()
  vi.stubGlobal('location', { href: `${ORIGIN}/`, assign })
  router = { push: vi.fn(async () => {}), revalidate: vi.fn(async () => {}), invalidateLoader: vi.fn() }
  setActiveRouter(router as unknown as Router)
  // The endpoint logs every handler error; the rows that throw expect it.
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  errorSpy.mockRestore()
  _resetActions()
  setActiveRouter(null as unknown as Router)
  document.body.innerHTML = ''
})

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

function define(c: HandlerCase, id: string): void {
  if (c.schema) _defineActionWithId(id, c.schema, (input: unknown, ctx: ActionContext) => c.handler(input, ctx))
  else _defineActionWithId(id, (ctx: ActionContext) => c.handler(ctx.json ?? ctx.formData, ctx))
}

type Settled = { state: 'resolved'; value: unknown } | { state: 'rejected'; error: unknown } | { state: 'pending' }

/** Settle `p`, or report it still pending after the request round trip. */
async function settle(p: Promise<unknown>): Promise<Settled> {
  const pending = new Promise<Settled>((r) => setTimeout(() => r({ state: 'pending' }), 20))
  return Promise.race([
    p.then(
      (value): Settled => ({ state: 'resolved', value }),
      (error: unknown): Settled => ({ state: 'rejected', error }),
    ),
    pending,
  ])
}

function expectDirect(settled: Settled, expected: Expected): void {
  switch (expected.kind) {
    case 'value':
      expect(settled).toEqual({ state: 'resolved', value: expected.value })
      return
    case 'failure':
      expect(settled.state).toBe('resolved')
      if (settled.state !== 'resolved') return
      expect(isActionFailure(settled.value)).toBe(true)
      expect(settled.value).toMatchObject({ status: expected.status, data: expected.data })

      return
    case 'redirect':
      // The browser navigates; the call never settles with a value its type does not have.
      expect(settled.state).toBe('pending')
      expect(router.push).toHaveBeenCalledWith(expected.to)
      return
    case 'reject':
      expect(settled.state).toBe('rejected')
      if (settled.state !== 'rejected') return
      expect(settled.error).toBeInstanceOf(Error)
      expect((settled.error as Error).message).toMatch(expected.message)
  }
}

function expectSubmission(sub: ReturnType<typeof useSubmission>, expected: Expected): void {
  expect(sub.pending()).toBe(false)
  switch (expected.kind) {
    case 'value':
      expect([sub.status(), sub.error(), sub.result()]).toEqual([200, undefined, expected.value])
      return
    case 'failure':
      expect([sub.status(), sub.error(), sub.result()]).toEqual([expected.status, undefined, expected.data])
      return
    case 'redirect':
      expect(router.push).toHaveBeenCalledWith(expected.to)
      return
    case 'reject':
      expect(sub.status()).toBe(500)
      expect(sub.error()).toMatch(expected.message)
      expect(sub.result()).toBeUndefined()
  }
}

const rows = handlerCases.map((c, i) => [c.name, c, i] as const)

describe('direct call in the browser (the client stub)', () => {
  it.each(rows)('%s', async (_name, c, i) => {
    const id = `action_direct_${i}`
    define(c, id)
    expectDirect(await settle(_actionStub(id)(c.input)), c.expected)
  })
})

describe('useSubmission().submit', () => {
  it.each(rows)('%s', async (_name, c, i) => {
    const id = `action_sub_${i}`
    define(c, id)
    const sub = useSubmission(_actionStub(id))
    await settle(sub.submit(c.input, { url: `${ORIGIN}/?_action=${id}` }))
    expectSubmission(sub, c.expected)
  })
})

describe('enhanced <Form>', () => {
  it.each(rows)('%s', async (_name, c, i) => {
    const id = `action_form_${i}`
    define(c, id)
    const onSuccess = vi.fn()
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(
      h(
        Form,
        { action: _actionStub(id), onSuccess },
        ...Object.entries(c.input).map(([name, value]) => h('input', { name, value })),
      ),
      el,
    )
    const form = el.querySelector('form')!
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    for (let n = 0; n < 5; n++) await tick()
    const sub = useSubmission(_actionStub(id))
    expectSubmission(sub, c.expected)
    if (c.expected.kind === 'value') expect(onSuccess).toHaveBeenCalledWith(c.expected.value)
    else expect(onSuccess).not.toHaveBeenCalled()
  })

  it('a redirect after an earlier success does not call onSuccess again', async () => {
    let n = 0
    _defineActionWithId('action_form_then_redirect', () => {
      n++
      if (n === 1) return { first: true }
      redirect('/next', 303)
    })
    const onSuccess = vi.fn()
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(Form, { action: _actionStub('action_form_then_redirect'), onSuccess }), el)
    const form = el.querySelector('form')!
    for (let round = 0; round < 2; round++) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      for (let t = 0; t < 5; t++) await tick()
    }
    expect(router.push).toHaveBeenCalledWith('/next')
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })
})

// ─── What sits between the caller and the action ────────────────────────────

describe('answers the action did not produce', () => {
  const ID = 'action_transport'

  beforeEach(() => {
    _defineActionWithId(ID, () => ({ ran: true }))
  })

  type Row = {
    name: string
    setup: () => void
    direct: (s: Settled) => void
    submission: (sub: ReturnType<typeof useSubmission>) => void
  }
  const rejectsWith = (re: RegExp) => (s: Settled) => {
    expect(s.state).toBe('rejected')
    if (s.state === 'rejected') expect((s.error as Error).message).toMatch(re)
  }

  const transportRows: Row[] = [
    {
      name: 'middleware refuses with a 401 text answer',
      setup: () => {
        gate = () => new Response('Sign in first', { status: 401, headers: { 'Content-Type': 'text/plain' } })
      },
      direct: rejectsWith(/401/),
      submission: (sub) => {
        expect([sub.status(), sub.result()]).toEqual([401, undefined])
        expect(sub.error()).toMatch(/401/)
      },
    },
    {
      name: 'middleware answers a non-JSON 422 (not a failure the action returned)',
      setup: () => {
        gate = () => new Response('<h1>Unprocessable</h1>', { status: 422, headers: { 'Content-Type': 'text/html' } })
      },
      direct: rejectsWith(/422/),
      submission: (sub) => {
        expect([sub.status(), sub.result()]).toEqual([422, undefined])
        expect(sub.error()).toMatch(/422/)
      },
    },
    {
      name: 'middleware redirects to a login page (fetch follows it)',
      setup: () => {
        gate = (ctx) => (ctx.url.pathname === '/login' ? new Response('<p>login</p>', { headers: { 'Content-Type': 'text/html' } }) : Response.redirect(`${ORIGIN}/login`, 302))
      },
      direct: (s) => {
        expect(s.state).toBe('pending')
        expect(assign).toHaveBeenCalledWith(`${ORIGIN}/login`)
      },
      submission: (sub) => {
        expect(assign).toHaveBeenCalledWith(`${ORIGIN}/login`)
        expect([sub.pending(), sub.error()]).toEqual([false, undefined])
      },
    },
    {
      name: 'the network fails',
      setup: () => {
        offline = true
      },
      direct: rejectsWith(/Failed to fetch/),
      submission: (sub) => {
        expect([sub.status(), sub.error(), sub.pending()]).toEqual([500, 'Failed to fetch', false])
      },
    },
  ]

  it.each(transportRows.map((r) => [r.name, r] as const))('direct call: %s', async (_name, row) => {
    row.setup()
    row.direct(await settle(_actionStub(ID)({})))
  })

  it.each(transportRows.map((r) => [r.name, r] as const))('useSubmission: %s', async (_name, row) => {
    row.setup()
    const sub = useSubmission(_actionStub(ID))
    await settle(sub.submit({}, { url: `${ORIGIN}/?_action=${ID}` }))
    row.submission(sub)
  })

  it('an unknown action rejects the direct call with the server message', async () => {
    rejectsWith(/Action not found/)(await settle(_actionStub('action_missing')({})))
  })
})
