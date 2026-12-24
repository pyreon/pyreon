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
import { _consumeTransfer } from '@pyreon/reactivity/internal'
import type { Router } from '@pyreon/router'
import { redirect, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { Form, isActionFailure, isRedirectError, useSubmission } from '../actions'
import { createServer } from '../entry-server'
import { ACTION_ANSWER_HEADER, actionAnswerResponse } from '../action-wire'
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

/**
 * A browser `fetch` into `target`: same-origin `Referer` (the page), redirects
 * followed the way a browser does (301/302/303 → GET without a body; 307/308
 * keep the method and body).
 */
function browserFetch(target: (req: Request) => Promise<Response>) {
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (offline) throw new TypeError('Failed to fetch')
    let url = new URL(String(input), `${ORIGIN}/`)
    let method = init?.method ?? 'GET'
    let body = init?.body ?? null
    const headers = new Headers(init?.headers)
    let redirected = false
    for (let hop = 0; hop < 5; hop++) {
      const req = new Request(url, { method, headers, body })
      // What a browser sends (happy-dom drops it from the init as a forbidden header).
      const from = new URL(globalThis.location.href)
      req.headers.set('Referer', new URL(from.pathname + from.search, url.origin).href)
      const res = await target(req)
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location !== null) {
        url = new URL(location, url)
        if (res.status !== 307 && res.status !== 308) {
          method = 'GET'
          body = null
        }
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
}

const serverFetch = browserFetch((req) => server(req))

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
      // The router navigates, then the call rejects with the redirect error,
      // as the same call throws redirect() on the server.
      expect(router.push).toHaveBeenCalledWith(expected.to)
      expect(settled.state).toBe('rejected')
      if (settled.state === 'rejected') expect(isRedirectError(settled.error)).toBe(true)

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
      name: 'middleware redirects to a login page (translated on the server)',
      setup: () => {
        gate = (ctx) =>
          ctx.url.pathname === '/login'
            ? new Response('<p>login</p>', { headers: { 'Content-Type': 'text/html' } })
            : Response.redirect(`${ORIGIN}/login?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`, 302)
      },
      // The visitor is on `/` (the Referer, and the page the form posts to).
      direct: (s) => {
        expect(s.state).toBe('pending')
        expect(assign).toHaveBeenCalledWith('/login?next=%2F')
        expect(router.push).not.toHaveBeenCalled()
      },
      submission: (sub) => {
        expect(assign).toHaveBeenCalledWith('/login?next=%2F')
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
    rejectsWith(/\[Pyreon\] Server action action_missing does not exist on this server\. .*reload it/)(
      await settle(_actionStub('action_missing')({})),
    )
  })
})

// ─── Redirects: one rule for every caller (#5136 review) ─────────────────────

type Caller = 'direct' | 'useSubmission' | 'Form'
const CALLERS: Caller[] = ['direct', 'useSubmission', 'Form']

interface CallOutcome {
  settled: Settled | null
  sub: ReturnType<typeof useSubmission>
  onSuccess: ReturnType<typeof vi.fn>
}

/** Call action `id` the way `caller` does; `page` is the page the visitor is on. */
async function callAs(caller: Caller, id: string, page = '/'): Promise<CallOutcome> {
  const onSuccess = vi.fn()
  let settled: Settled | null = null
  if (caller === 'direct') settled = await settle(_actionStub(id)({}))
  else if (caller === 'useSubmission') {
    await settle(useSubmission(_actionStub(id)).submit({}, { url: `${ORIGIN}${page}?_action=${id}` }))
  } else {
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(Form, { action: _actionStub(id), onSuccess }), el)
    const form = el.querySelector('form')!
    form.action = `${ORIGIN}${page}?_action=${id}`
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    for (let n = 0; n < 8; n++) await tick()
  }

  return { settled, sub: useSubmission(_actionStub(id)), onSuccess }
}

describe('a redirect is followed by one rule for every caller', () => {
  const targets = [
    { name: 'an in-app path', to: '/next', kind: 'internal' },
    { name: 'an external URL', to: 'https://checkout.example.com/pay', kind: 'external' },
    { name: 'a javascript: URL', to: 'javascript:alert(1)', kind: 'block' },
    { name: 'a protocol-relative URL', to: '//evil.example/x', kind: 'block' },
  ] as const
  const cases = targets.flatMap((t) =>
    CALLERS.flatMap((caller) => [true, false].map((withRouter) => [t.name, caller, withRouter, t] as const)),
  )

  it.each(cases)('%s — %s, router: %s', async (_name, caller, withRouter, target) => {
    if (!withRouter) setActiveRouter(null as unknown as Router)
    vi.stubGlobal('fetch', vi.fn(async () => actionAnswerResponse({ kind: 'redirect', to: target.to }, 200)))
    const id = `action_redirect_${caller}`
    const { settled, sub, onSuccess } = await callAs(caller, id)
    expect(onSuccess).not.toHaveBeenCalled()
    if (target.kind === 'block') {
      expect(router.push).not.toHaveBeenCalled()
      expect(assign).not.toHaveBeenCalled()
      if (settled) {
        expect(settled.state).toBe('rejected')
        if (settled.state === 'rejected') expect((settled.error as Error).message).toMatch(/is not navigable/)
      } else expect(sub.error()).toMatch(/is not navigable/)

      return
    }
    expect(sub.error()).toBeUndefined()
    if (target.kind === 'external' || !withRouter) {
      expect(assign).toHaveBeenCalledWith(target.to)
      expect(router.push).not.toHaveBeenCalled()
      if (settled) expect(settled.state).toBe('pending')

      return
    }
    expect(router.push).toHaveBeenCalledWith(target.to)
    expect(assign).not.toHaveBeenCalled()
    if (settled) {
      expect(settled.state).toBe('rejected')
      if (settled.state === 'rejected') expect(isRedirectError(settled.error)).toBe(true)
    }
  })

  it.each(CALLERS)("the action's own redirect() to an external URL loads it — %s", async (caller) => {
    _defineActionWithId(`action_external_${caller}`, () => redirect('https://checkout.example.com/pay', 303))
    await callAs(caller, `action_external_${caller}`)
    expect(assign).toHaveBeenCalledWith('https://checkout.example.com/pay')
    expect(router.push).not.toHaveBeenCalled()
  })

  it('an in-app redirect rejects the direct call after the navigation starts, so finally runs', async () => {
    _defineActionWithId('action_inapp', () => redirect('/done', 303))
    const order: string[] = []
    router.push.mockImplementation(async () => {
      order.push('push')
    })
    await _actionStub('action_inapp')({})
      .catch((err: unknown) => order.push(isRedirectError(err) ? 'redirect error' : 'other error'))
      .finally(() => order.push('finally'))
    expect(order).toEqual(['push', 'redirect error', 'finally'])
  })
})

// ─── Gates in front of the action (#5136 review) ─────────────────────────────

describe('a gate answer reaches every caller as the page-level outcome', () => {
  const ID = 'action_gated'
  let ran = 0

  beforeEach(() => {
    ran = 0
    _defineActionWithId(ID, () => {
      ran++
      return { ran: true }
    })
    vi.stubGlobal('location', { href: `${ORIGIN}/dashboard`, assign })
  })

  it.each(CALLERS)('a cross-origin sign-in redirect loads it, next= naming the page — %s', async (caller) => {
    gate = (ctx) =>
      Response.redirect(`https://idp.example/authorize?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`, 302)
    const { settled, onSuccess } = await callAs(caller, ID, '/dashboard')
    expect(assign).toHaveBeenCalledWith('https://idp.example/authorize?next=%2Fdashboard')
    expect(router.push).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
    if (settled) expect(settled.state).toBe('pending')
    expect(ran).toBe(0)
  })

  it.each(CALLERS)('a 403 keeps its status and the action never runs — %s', async (caller) => {
    gate = () => new Response('Forbidden', { status: 403 })
    const { settled, sub, onSuccess } = await callAs(caller, ID, '/dashboard')
    expect(onSuccess).not.toHaveBeenCalled()
    if (settled) {
      expect(settled.state).toBe('rejected')
      if (settled.state === 'rejected') expect((settled.error as Error).message).toMatch(/did not run: .*HTTP 403/)
    } else expect([sub.status(), sub.error()]).toEqual([403, expect.stringMatching(/did not run: .*HTTP 403/)])
    expect(ran).toBe(0)
  })

  it.each(CALLERS)('a 308 back to the same action request runs it once and keeps its result — %s', async (caller) => {
    gate = (ctx) => {
      if (ctx.url.searchParams.has('c')) return undefined
      const next = new URL(ctx.url.href)
      next.searchParams.set('c', '1')

      return new Response(null, { status: 308, headers: { Location: next.pathname + next.search } })
    }
    const { settled, sub, onSuccess } = await callAs(caller, ID, '/dashboard')
    expect(ran).toBe(1)
    expect(assign).not.toHaveBeenCalled()
    if (settled) expect(settled).toEqual({ state: 'resolved', value: { ran: true } })
    else expect([sub.status(), sub.result()]).toEqual([200, { ran: true }])
    if (caller === 'Form') expect(onSuccess).toHaveBeenCalledWith({ ran: true })
  })
})

// ─── Answers that did not come from the action endpoint ──────────────────────

describe('an answer without the action answer header is never read as one', () => {
  const foreign = [
    ['a plain 200 JSON', () => Response.json({ saved: true }), 200, /did not come from the action endpoint/],
    ['a 200 HTML page (SPA fallback)', () => new Response('<div id=app></div>', { headers: { 'Content-Type': 'text/html' } }), 200, /did not come from the action endpoint/],
    ['a 204', () => new Response(null, { status: 204 }), 204, /did not come from the action endpoint/],
    ['a 401 JSON that looks like a redirect envelope', () => Response.json({ kind: 'redirect', to: 'javascript:alert(1)' }, { status: 401 }), 401, /HTTP 401/],
  ] as const

  it.each(foreign.flatMap(([name, make, status, message]) => CALLERS.map((c) => [name, c, make, status, message] as const)))(
    '%s — %s',
    async (_name, caller, make, status, message) => {
      vi.stubGlobal('fetch', vi.fn(async () => make()))
      const { settled, sub, onSuccess } = await callAs(caller, 'action_foreign')
      expect(assign).not.toHaveBeenCalled()
      expect(router.push).not.toHaveBeenCalled()
      expect(onSuccess).not.toHaveBeenCalled()
      if (settled) {
        expect(settled.state).toBe('rejected')
        if (settled.state === 'rejected') expect((settled.error as Error).message).toMatch(message)
      } else {
        expect(sub.status()).toBe(status)
        expect(sub.error()).toMatch(message)
      }
    },
  )
})

// ─── A new page posting to an old server (rolling deploy) ──────────────────

describe('a page post answered by a zero server from before the answer header', () => {
  // What the old server sent: the envelope, no X-Zero-Action-Answer.
  const old = [
    ['a success', () => Response.json({ kind: 'data', status: 200, data: { saved: true } }), { kind: 'data', status: 200, data: { saved: true } }],
    ['a fail(422)', () => Response.json({ kind: 'data', status: 422, data: { error: 'x' } }, { status: 422 }), { kind: 'data', status: 422, data: { error: 'x' } }],
    ['an error', () => Response.json({ kind: 'error', message: 'Internal server error' }, { status: 500 }), { kind: 'error', status: 500 }],
  ] as const

  it.each(old.flatMap(([name, make, expected]) => (['useSubmission', 'Form'] as const).map((c) => [name, c, make, expected] as const)))(
    '%s — %s reads it as before',
    async (_name, caller, make, expected) => {
      vi.stubGlobal('fetch', vi.fn(async () => make()))
      const { sub, onSuccess } = await callAs(caller, 'action_old_server')
      expect(sub.status()).toBe(expected.status)
      if (expected.kind === 'data') {
        expect(sub.result()).toEqual(expected.data)
        expect(sub.error()).toBeUndefined()
        if (caller === 'Form') expect(onSuccess).toHaveBeenCalledTimes(expected.status < 400 ? 1 : 0)
      } else expect(sub.error()).toBe('Internal server error')
    },
  )

  it.each(['useSubmission', 'Form'] as const)('a redirect envelope — %s still goes through the one redirect rule', async (caller) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ kind: 'redirect', to: '/next' })))
    await callAs(caller, 'action_old_redirect')
    expect(router.push).toHaveBeenCalledWith('/next')
    vi.mocked(router.push).mockClear()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ kind: 'redirect', to: 'javascript:alert(1)' })))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sub } = await callAs(caller, 'action_old_redirect_js')
    expect(router.push).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
    expect(sub.error()).toMatch(/is not navigable/)
    warn.mockRestore()
  })

  const lookalikes = [
    ['an extra key', () => Response.json({ kind: 'data', status: 200, data: 1, extra: true })],
    ['a status that differs from the HTTP status', () => Response.json({ kind: 'data', status: 422, data: 1 })],
    ['a redirect envelope that is not a 200', () => Response.json({ kind: 'redirect', to: '/next' }, { status: 202 })],
    ['an error envelope with a 2xx', () => Response.json({ kind: 'error', message: 'x' })],
    ['not JSON', () => new Response(JSON.stringify({ kind: 'data', status: 200, data: 1 }), { headers: { 'Content-Type': 'text/html' } })],
    [
      'an envelope reached through a redirect',
      () => {
        const res = Response.json({ kind: 'data', status: 200, data: 1 })
        Object.defineProperty(res, 'redirected', { value: true })
        Object.defineProperty(res, 'url', { value: `${ORIGIN}/elsewhere` })

        return res
      },
    ],
  ] as const

  it.each(lookalikes.flatMap(([name, make]) => (['useSubmission', 'Form'] as const).map((c) => [name, c, make] as const)))(
    '%s — %s is not accepted',
    async (name, caller, make) => {
      vi.stubGlobal('fetch', vi.fn(async () => make()))
      const { sub, onSuccess } = await callAs(caller, 'action_lookalike')
      expect(onSuccess).not.toHaveBeenCalled()
      expect(sub.result()).toBeUndefined()
      if (name === 'an envelope reached through a redirect') expect(assign).toHaveBeenCalledWith(`${ORIGIN}/elsewhere`)
      else expect(sub.error()).toMatch(/Action failed: HTTP/)
    },
  )

  it('the direct call does not accept it: the old endpoint answered it with raw JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ kind: 'data', status: 200, data: { saved: true } })))
    const { settled } = await callAs('direct', 'action_old_direct')
    expect(settled?.state).toBe('rejected')
  })
})

// ─── A fire-and-forget call (onClick={() => save()}) ───────────────────────

/** Run `act` with only this listener on unhandledRejection, and report what it saw. */
async function unhandledDuring(act: () => void): Promise<unknown[]> {
  const seen: unknown[] = []
  const previous = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  const listener = (reason: unknown) => void seen.push(reason)
  process.on('unhandledRejection', listener)
  try {
    act()
    for (let n = 0; n < 10; n++) await tick()
    await new Promise((r) => setTimeout(r, 20))
  } finally {
    process.off('unhandledRejection', listener)
    for (const l of previous) process.on('unhandledRejection', l)
  }

  return seen
}

describe('a direct call nobody awaits', () => {
  it('an in-app redirect is not reported as an unhandled rejection; awaited, it still rejects with the redirect error', async () => {
    _defineActionWithId('action_go', () => {
      throw redirect('/next')
    })
    const save = _actionStub('action_go')
    expect(await unhandledDuring(() => void save({}))).toEqual([])
    expect(router.push).toHaveBeenCalledWith('/next')
    const settled = await settle(save({}))
    expect(settled.state === 'rejected' && isRedirectError(settled.error)).toBe(true)
  })

  it('a real failure is still reported', async () => {
    _defineActionWithId('action_boom', () => {
      throw new Error('boom')
    })
    const seen = await unhandledDuring(() => void _actionStub('action_boom')({}))
    expect(seen.length).toBe(1)
    expect(String((seen[0] as Error).message)).toContain('boom')
  })
})

describe('a redirect whose navigation fails', () => {
  // #5143: the router reports a failed push() the framework started only
  // through `_reportFailure`, and the push rejects. Every caller must hand it
  // over exactly once and never surface it as an unhandled rejection.
  it.each(CALLERS)('is reported once through the router and never unhandled — %s', async (caller) => {
    const failure = new Error('route code did not load')
    const reportFailure = vi.fn()
    router.push.mockImplementation(async () => {
      throw failure
    })
    setActiveRouter({ ...router, _reportFailure: reportFailure } as unknown as Router)
    vi.stubGlobal('fetch', vi.fn(async () => actionAnswerResponse({ kind: 'redirect', to: '/next' }, 200)))
    const id = `action_nav_fails_${caller}`
    let outcome: CallOutcome | undefined
    const seen = await unhandledDuring(() => {
      void callAs(caller, id).then((o) => {
        outcome = o
      })
    })
    for (let n = 0; n < 10 && outcome === undefined; n++) await tick()
    expect(seen).toEqual([])
    expect(reportFailure).toHaveBeenCalledTimes(1)
    expect(reportFailure).toHaveBeenCalledWith(failure, '/next')
    expect(outcome?.onSuccess).not.toHaveBeenCalled()
    expect(outcome?.sub.error()).toBeUndefined()
    if (caller === 'direct') {
      expect(outcome?.settled?.state).toBe('rejected')
      if (outcome?.settled?.state === 'rejected') expect(isRedirectError(outcome.settled.error)).toBe(true)
    }
  })
})

// ─── What a blocked redirect target does ────────────────────────────────────

describe('the development warning for a blocked target', () => {
  it('says that nothing navigates, never "Redirecting to /"', async () => {
    _defineActionWithId('action_blocked', () => {
      throw redirect('javascript:alert(1)')
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => actionAnswerResponse({ kind: 'redirect', to: 'javascript:alert(1)' }, 200)))
    await settle(_actionStub('action_blocked')({}))
    const text = warn.mock.calls.map((c) => String(c[0])).join('\n')
    expect(text).toContain('nothing navigates')
    expect(text).not.toContain('Redirecting to "/"')
    warn.mockRestore()
  })
})

// ─── Base path, two forms of one action, binary arguments ───────────────────

describe('a direct call under base', () => {
  const based = createServer({
    routes: [
      { path: '/', component: () => h('p', null, 'home') },
      { path: '*', component: () => h('p', null, 'not found') },
    ],
    config: { mode: 'ssr', ssr: { mode: 'string' }, base: '/app/' },
    middleware: [(ctx) => gate(ctx)],
  })

  beforeEach(() => {
    setActiveRouter({ ...router, _base: '/app' } as unknown as Router)
    vi.stubGlobal('location', { href: `${ORIGIN}/app/dashboard`, assign })
    vi.stubGlobal('fetch', vi.fn(browserFetch((req) => based(req))))
  })

  it('posts to <base>/_zero/actions/<id>', async () => {
    _defineActionWithId('action_based', () => ({ ok: true }))
    expect(await settle(_actionStub('action_based')({}))).toEqual({ state: 'resolved', value: { ok: true } })
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('/app/_zero/actions/action_based')
  })

  it('says which page it is sent from, for an app whose Referrer-Policy leaves the path out', async () => {
    _defineActionWithId('action_based', () => ({ ok: true }))
    vi.stubGlobal('location', { href: `${ORIGIN}/app/dashboard?tab=1`, pathname: '/app/dashboard', assign })
    await settle(_actionStub('action_based')({}))
    expect(vi.mocked(fetch).mock.calls[0]![1]?.headers).toMatchObject({ 'X-Zero-Action-Page': '/app/dashboard' })
  })

  it('does not say it to another origin, whose CORS list would have to name the header', async () => {
    _defineActionWithId('action_based', () => ({ ok: true }))
    const base = document.createElement('base')
    base.href = 'https://api.example.com/'
    document.head.append(base)
    try {
      expect(new URL('/x', document.baseURI).origin).toBe('https://api.example.com')
      await settle(_actionStub('action_based')({}))
    } finally {
      base.remove()
    }
    expect(Object.keys(vi.mocked(fetch).mock.calls[0]![1]?.headers ?? {})).toEqual(['Content-Type', 'Accept', 'X-Zero-Action'])
  })

  // The router adds the base in the browser, so the answer must not have it: it would be there twice.
  it.each(['/done', '/app/done'])("sends an action's redirect to %s without the base, for the router to follow", async (target) => {
    _defineActionWithId('action_based_go', () => {
      throw redirect(target)
    })
    for (const path of ['/app/_zero/actions/action_based_go', '/app/?_action=action_based_go']) {
      const answer = await based(
        new Request(ORIGIN + path, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', 'x-zero-action': '1', origin: ORIGIN } }),
      )
      expect(await answer.json()).toMatchObject({ kind: 'redirect', to: '/done' })
    }
    // A caller that is not the framework reads the target from a header.
    const plain = await based(new Request(`${ORIGIN}/app/_zero/actions/action_based_go`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }))
    expect(plain.headers.get('x-zero-redirect')).toBe('/done')

    await settle(_actionStub('action_based_go')({}))
    expect(router.push).toHaveBeenCalledWith('/done')
  })

  it('a sign-in redirect loads <base>/login with next= naming the page', async () => {
    _defineActionWithId('action_based_gated', () => ({ ok: true }))
    gate = (ctx) =>
      ctx.url.pathname.includes('/_zero/')
        ? Response.redirect(`${ORIGIN}/app/login?next=${encodeURIComponent(ctx.url.pathname)}`, 302)
        : undefined
    expect((await settle(_actionStub('action_based_gated')({}))).state).toBe('pending')
    expect(assign).toHaveBeenCalledWith('/app/login?next=%2Fapp%2Fdashboard')
  })
})

describe('a direct call under base, with no router', () => {
  const based = createServer({
    routes: [
      { path: '/', component: () => h('p', null, 'home') },
      { path: '*', component: () => h('p', null, 'not found') },
    ],
    config: { mode: 'ssr', ssr: { mode: 'string' }, base: '/app/' },
    middleware: [(ctx) => gate(ctx)],
  })

  beforeEach(() => {
    // No router (a direct call from a module outside any app): the base is
    // the one zero's plugin compiles in as __ZERO_BASE__.
    setActiveRouter(null as unknown as Router)
    vi.stubGlobal('__ZERO_BASE__', '/app/')
    vi.stubGlobal('location', { href: `${ORIGIN}/app/dashboard`, assign })
    vi.stubGlobal('fetch', vi.fn(browserFetch((req) => based(req))))
  })

  it('posts to <base>/_zero/actions/<id>', async () => {
    _defineActionWithId('action_based_norouter', () => ({ ok: true }))
    expect(await settle(_actionStub('action_based_norouter')({}))).toEqual({ state: 'resolved', value: { ok: true } })
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe('/app/_zero/actions/action_based_norouter')
  })

  it("loads the action's in-app redirect under <base>", async () => {
    _defineActionWithId('action_based_norouter_go', () => {
      throw redirect('/done')
    })
    expect((await settle(_actionStub('action_based_norouter_go')({}))).state).toBe('pending')
    expect(assign).toHaveBeenCalledWith('/app/done')
  })
})

describe('production messages', () => {
  // The short forms `pyreon doctor diagnose` explains; development appends the case.
  beforeEach(() => vi.stubEnv('NODE_ENV', 'production'))
  afterEach(() => vi.unstubAllEnvs())

  it('an answer from outside the action endpoint is "Action failed: HTTP <status>"', async () => {
    _defineActionWithId('action_prod_foreign', () => ({ ok: true }))
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ saved: true })))
    const settled = await settle(_actionStub('action_prod_foreign')({}))
    expect(settled.state === 'rejected' && (settled.error as Error).message).toBe('[Pyreon] Action failed: HTTP 200')
  })

  it('a binary argument names the action, not the kind', async () => {
    _defineActionWithId('action_prod_binary', () => ({ ok: true }))
    const settled = await settle(_actionStub('action_prod_binary')({ file: new Blob(['x']) }))
    expect(settled.state === 'rejected' && (settled.error as Error).message).toBe(
      '[Pyreon] Server action action_prod_binary was called directly with a binary argument',
    )
  })
})

describe('ctx.invalidate reaches the browser before the caller acts on the answer', () => {
  // The consumer `@pyreon/query` registers; what it does with the keys is tested there.
  const heard = vi.fn()
  beforeEach(() => {
    heard.mockReset()
    _consumeTransfer('invalidate', heard)
  })
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__PYREON_TRANSFER__
  })

  it('the direct call: before it resolves', async () => {
    _defineActionWithId('action_inv', (ctx: ActionContext) => {
      ctx.invalidate(['posts'])
      return 'saved'
    })
    const saved = _actionStub('action_inv')({}).then((value) => [value, heard.mock.calls.length])
    expect(await saved).toEqual(['saved', 1])
    expect(heard).toHaveBeenCalledWith([['posts']])
  })

  // What had been heard when the router was called. The assertion stands outside
  // the mock: the caller handles a rejection of the router, so one thrown in it is lost.
  it('useSubmission: before the route\'s loaders run again', async () => {
    _defineActionWithId('action_inv_sub', (ctx: ActionContext) => ctx.invalidate(['posts']))
    const heardBy: unknown[][] = []
    router.revalidate.mockImplementation(async () => void heardBy.push([...heard.mock.calls]))
    await submitIn('action_inv_sub')
    expect(heardBy).toEqual([[[[['posts']]]]])
  })

  it('a redirect: before the navigation starts', async () => {
    _defineActionWithId('action_inv_go', (ctx: ActionContext) => {
      ctx.invalidate(['posts'])
      throw redirect('/posts')
    })
    const heardBy: unknown[][] = []
    router.push.mockImplementation(async (to: string) => void heardBy.push([to, ...heard.mock.calls]))
    await submitIn('action_inv_go')
    expect(heardBy).toEqual([['/posts', [[['posts']]]]])
  })

  it('a superseded submission still reports what it changed', async () => {
    _defineActionWithId('action_inv_two', async (ctx: ActionContext) => {
      const p = String(ctx.formData?.get('p'))
      if (p === 'A') await new Promise((r) => setTimeout(r, 15))
      ctx.invalidate(['cart', p])
    })
    const sub = useSubmission(_actionStub('action_inv_two'))
    const url = `${ORIGIN}/?_action=action_inv_two`
    await Promise.all([sub.submit({ p: 'A' }, { url }), sub.submit({ p: 'B' }, { url })])
    expect(heard.mock.calls).toEqual([[[['cart', 'B']]], [[['cart', 'A']]]])
  })

  it('an answer that is not the action endpoint\'s is never read for keys', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ kind: 'data', status: 200, invalidate: [[]] })),
    )
    await settle(_actionStub('action_foreign')({}))
    expect(heard).not.toHaveBeenCalled()
  })

  it('an answer cannot write another package\'s state', async () => {
    const store = vi.fn()
    _consumeTransfer('store', store)
    const entries = [{ k: 'store', v: { user: { role: 'admin' } } }]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { kind: 'data', status: 200, data: 'saved', transfer: entries, store: entries },
          { headers: { [ACTION_ANSWER_HEADER]: '1' } },
        ),
      ),
    )
    expect(await _actionStub('action_other_state')({})).toBe('saved')
    expect([store.mock.calls, heard.mock.calls]).toEqual([[], []])
  })

  function submitIn(id: string): Promise<void> {
    return useSubmission(_actionStub(id)).submit({}, { url: `${ORIGIN}/?_action=${id}` })
  }
})

describe('two <Form>s of one action', () => {
  it('each submission gets its own answer, even when a newer one owns the shared state', async () => {
    _defineActionWithId('action_cart', async (ctx: ActionContext) => {
      const product = String(ctx.formData?.get('p'))
      if (product === 'A') await new Promise((r) => setTimeout(r, 30))
      return { added: product }
    })
    const onA = vi.fn()
    const onB = vi.fn()
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(
      h(
        'div',
        null,
        h(Form, { action: _actionStub('action_cart'), onSuccess: onA }, h('input', { name: 'p', value: 'A' })),
        h(Form, { action: _actionStub('action_cart'), onSuccess: onB }, h('input', { name: 'p', value: 'B' })),
      ),
      el,
    )
    const [formA, formB] = Array.from(el.querySelectorAll('form'))
    formA!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick()
    formB!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, 80))
    expect(onA).toHaveBeenCalledWith({ added: 'A' })
    expect(onB).toHaveBeenCalledWith({ added: 'B' })
    // The shared state is the newer submission's.
    expect(useSubmission(_actionStub('action_cart')).result()).toEqual({ added: 'B' })
  })
})

describe('a direct call with a binary argument', () => {
  it.each([
    ['a File', { file: new File(['x'], 'a.txt') }],
    ['a Blob', { nested: [{ blob: new Blob(['x']) }] }],
    ['FormData', new FormData()],
  ] as const)('%s is refused before sending, naming <Form>', async (what, input) => {
    _defineActionWithId('action_binary', () => ({ ok: true }))
    const settled = await settle(_actionStub('action_binary')(input))
    expect(settled.state).toBe('rejected')
    if (settled.state === 'rejected') {
      expect((settled.error as Error).message).toContain(`called directly with ${what}`)
      expect((settled.error as Error).message).toContain('<Form')
    }
    expect(fetch).not.toHaveBeenCalled()
  })
})
