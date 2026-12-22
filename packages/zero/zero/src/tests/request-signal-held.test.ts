// @vitest-environment node
/**
 * A loader or a handler may wait for nothing but its request's signal. On Node
 * a Request's signal follows the one it was made with only while that Request
 * is alive, and such a wait keeps nothing alive. So a Request the framework
 * passes on lives as long as the visitor's own, which the server holds until
 * its answer is out (`node-runner-lifecycle.test.ts`).
 *
 * Each case forces a collection during the wait.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { compose } from '../middleware'
import { _defineActionWithId, _resetActions } from '../internal'

setFlagsFromString('--expose-gc')
const gc = runInNewContext('gc') as () => void
const ORIGIN = 'http://localhost'
const Page: ComponentFn = () => h('p', null, 'page')

let state = 'none'

/** Waits for the signal and for nothing else. */
const wait = async (request: Request | undefined): Promise<{ ok: true }> => {
  state = 'waiting'
  await new Promise((resolve) => request?.signal.addEventListener('abort', resolve, { once: true }))
  state = 'heard'

  return { ok: true }
}

/** What middleware does to give the handlers behind it another Request. */
const replaceRequest: Middleware = (ctx) => {
  ctx.req = new Request(ctx.req, { headers: { ...Object.fromEntries(ctx.req.headers), 'x-user': 'u1' } })
}

const app = (middleware: Middleware[]) => {
  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the page under test exists
  const routes: RouteRecord[] = [
    { path: '/wait', component: Page, serverLoader: ({ request }: LoaderContext) => wait(request) },
  ]

  return createServer({
    routes,
    config: { mode: 'ssr', ssr: { mode: 'string' } },
    middleware,
    apiRoutes: [{ pattern: '/api/wait', module: { GET: ({ request }) => wait(request).then((body) => Response.json(body)) } }],
  })
}

// Held here, as a running server holds its app.
let server: ReturnType<typeof app>

describe.each([
  ['one middleware replaces the request', [replaceRequest]],
  ['two replace it', [replaceRequest, replaceRequest]],
  ['two composed into one replace it', [compose(replaceRequest, replaceRequest)]],
] as [string, Middleware[]][])('a wait for the visitor to leave survives a collection: %s', (_name, middleware) => {
  beforeEach(() => {
    state = 'none'
    _resetActions()
    _defineActionWithId('action_signal_save', async () => ({ saved: true }))
    server = app(middleware)
  })

  const form: RequestInit = {
    method: 'POST',
    body: new URLSearchParams({ x: '1' }),
    headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
  }

  it.each([
    ['a loader on a page load', '/wait', {}],
    ['a loader on a client navigation', '/_pyreon/data?path=/wait', {}],
    ['a loader of the page rendered after a form action', '/wait?_action=action_signal_save', form],
    ['an API route', '/api/wait', {}],
  ] as [string, string, RequestInit][])('%s', async (_name, path, init) => {
    const leave = new AbortController()
    const visitor = new Request(ORIGIN + path, { ...init, signal: leave.signal })
    void server(visitor)
    await vi.waitFor(() => expect(state).toBe('waiting'))
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      gc()
    }
    leave.abort()
    await vi.waitFor(() => expect(state).toBe('heard'))
    // Held until here, as the server holds it.
    expect(visitor.signal.aborted).toBe(true)
  })
})
