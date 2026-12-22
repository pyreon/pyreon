/**
 * A redirect after a form post is a 303, so the browser opens the new page with
 * a GET. One row for every source of a redirect zero answers a page request
 * with: a new source belongs in `SOURCES`.
 *
 * Each row runs as a plain form post (303), as the enhanced submission of
 * `<Form>` (an answer `fetch` never follows by itself) and as a GET (the status
 * the redirect asks for).
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { redirect } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Form } from '../actions'
import { createServer } from '../entry-server'
import { _defineActionWithId, _registerActionRoutes, _resetActions } from '../internal'
import { createPreviewHandler } from '../preview'
import { redirectStatus } from '../redirect-status'
import { requireUser, sessionMiddleware } from '../session'
import type { RouteMiddlewareEntry } from '../types'

type RedirectCode = 301 | 302 | 303 | 307 | 308

const CODES: RedirectCode[] = [301, 302, 303, 307, 308]
const SECRET = 'a-secret-of-at-least-thirty-two-characters'
const ACTION = 'action_save'

interface Source {
  name: string
  /** What the page's route record adds. */
  record?: Partial<RouteRecord>
  /** App-wide middleware. */
  middleware?: Middleware[]
  /** The page's own middleware (a route file's `middleware` export). */
  route?: Middleware
  /** What the action does; by default it answers a validation failure's data. */
  action?: () => unknown
  /** Path of the request; by default the page. */
  path?: string
  to: string
  /** Status of a GET; `null` when a GET does not redirect. */
  get: number | null
  /** The action ran before the redirect. */
  runs: boolean
  /** A redirect the app built itself: the same for every method. */
  own?: true
}

const session = sessionMiddleware({ secret: SECRET })
const signIn = requireUser({ redirectTo: '/login' })

const SOURCES: Source[] = [
  ...CODES.map(
    (code): Source => ({
      name: `the action's redirect(to, ${code})`,
      action: () => redirect('/next', code),
      to: '/next',
      get: null,
      runs: true,
    }),
  ),
  ...CODES.map(
    (code): Source => ({
      name: `a loader's redirect(to, ${code})`,
      record: { loader: async () => redirect('/next', code) },
      to: '/next',
      get: code,
      runs: true,
    }),
  ),
  {
    name: "a server loader's redirect(to)",
    record: { serverLoader: async () => redirect('/next') },
    to: '/next',
    get: 307,
    runs: true,
  },
  { name: "a guard's path", record: { beforeEnter: () => '/next' }, to: '/next', get: 307, runs: true },
  {
    name: "a guard's redirect(to, 302)",
    record: { beforeEnter: () => redirect('/next', 302) },
    to: '/next',
    get: 302,
    runs: true,
  },
  { name: "the route record's middleware", record: { middleware: () => '/next' }, to: '/next', get: 307, runs: true },
  {
    name: "a component's redirect(to)",
    record: { component: () => redirect('/next') },
    to: '/next',
    get: 307,
    runs: true,
  },
  {
    name: 'requireUser() for the app',
    middleware: [session, signIn],
    to: '/login?next=%2Fedit',
    get: 302,
    runs: false,
  },
  {
    name: 'requireUser() for the page',
    middleware: [session],
    route: signIn,
    to: '/login?next=%2Fedit',
    get: 302,
    runs: false,
  },
  {
    name: 'the preview handler, on',
    middleware: [createPreviewHandler({ secret: SECRET, token: 'preview-token' })],
    path: '/api/preview?token=preview-token&redirect=/next',
    to: '/next',
    get: 307,
    runs: false,
  },
  {
    name: 'the preview handler, off',
    middleware: [createPreviewHandler({ secret: SECRET, token: 'preview-token' })],
    path: '/api/preview/exit?redirect=/next',
    to: '/next',
    get: 307,
    runs: false,
  },
  ...([307, 308] as const).map(
    (code): Source => ({
      name: `a ${code} Response the app's middleware builds`,
      middleware: [() => new Response(null, { status: code, headers: { location: '/next' } })],
      to: '/next',
      get: code,
      runs: false,
      own: true,
    }),
  ),
]

let runs = 0

beforeEach(() => {
  runs = 0
})

afterEach(() => {
  _resetActions()
})

function serverFor(source: Source, mode: 'string' | 'stream') {
  const action = _defineActionWithId(ACTION, async () => {
    runs++

    return source.action ? source.action() : { error: 'Title is required' }
  })
  _registerActionRoutes({ [ACTION]: '/edit' })
  const page: RouteRecord = {
    path: '/edit',
    component: () => h(Form, { action }, h('input', { name: 'title' })),
    ...source.record,
  } as RouteRecord
  const routeMiddleware: RouteMiddlewareEntry[] = source.route
    ? [{ pattern: '/edit', middleware: source.route }]
    : []

  return createServer({
    routes: [page, { path: '/next', component: () => h('p', null, 'next') }],
    routeMiddleware,
    ...(source.middleware ? { middleware: source.middleware } : {}),
    config: { ssr: { mode } },
  })
}

function submission(source: Source, headers: Record<string, string> = {}): Request {
  const path = source.path ?? `/edit?_action=${ACTION}`

  return new Request(`http://localhost${path}`, {
    method: 'POST',
    body: new URLSearchParams({ title: '', password: 'typed by the visitor' }),
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
  })
}

/** `requireUser` names the page in `next=`; the form's own `_action` stays in it. */
const locationOf = (res: Response) => (res.headers.get('location') ?? '').replace(/%3F_action%3D\w+$/, '')

describe.each(['string', 'stream'] as const)('a redirect after a form post (%s)', (mode) => {
  it.each(SOURCES.map((source) => [source.name, source] as const))('%s', async (_name, source) => {
    const server = serverFor(source, mode)

    const posted = await server(submission(source))
    expect(locationOf(posted)).toBe(source.to)
    expect(posted.status).toBe(source.own ? source.get : 303)
    expect(await posted.text()).toBe('')
    expect(runs).toBe(source.runs ? 1 : 0)
  })

  it.each(SOURCES.filter((source) => source.get !== null).map((source) => [source.name, source] as const))(
    'a GET keeps the status: %s',
    async (_name, source) => {
      const server = serverFor(source, mode)
      const opened = await server(new Request(`http://localhost${source.path ?? '/edit'}`))
      expect(locationOf(opened)).toBe(source.to)
      expect(opened.status).toBe(source.get)
      expect(runs).toBe(0)
    },
  )
})

describe('an enhanced submission', () => {
  // The two sources that answer the submission itself; the page does not
  // render again for one, so a loader or a guard cannot redirect it.
  const answers = SOURCES.filter((source) => source.path === undefined && (source.action || !source.runs))

  it.each(answers.map((source) => [source.name, source] as const))('%s', async (_name, source) => {
    const server = serverFor(source, 'string')
    const res = await server(submission(source, { 'x-zero-action': '1' }))
    if (source.own) {
      expect(res.status).toBe(source.get)

      return
    }

    // `fetch` would follow a 3xx, so it is data; at most a 303, never a repeat of the post.
    expect([200, 303]).toContain(res.status)
    if (res.status === 200) {
      const answer = (await res.json()) as { kind: string; to: string }
      expect(answer.kind).toBe('redirect')
      expect(answer.to.replace(/%3F_action%3D\w+$/, '')).toBe(source.to)
    }
  })
})

describe('redirectStatus', () => {
  it('keeps the status for GET and HEAD, and is 303 for every other method', () => {
    for (const code of CODES) {
      expect(redirectStatus('GET', code)).toBe(code)
      expect(redirectStatus('HEAD', code)).toBe(code)
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(redirectStatus(method, code)).toBe(303)
    }
  })
})
