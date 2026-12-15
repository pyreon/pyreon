// @vitest-environment node
//
// #5070 follow-up: a handler registered in MIDDLEWARE (the documented
// pattern: tag every error with the visitor's request id) hears the errors of
// its own request's page render, a streamed body and a render an API route
// runs, although each of those runs in its own request frame, and never the
// errors of an overlapping request. It is removed when the request's last
// part ends.
import { type ComponentFn, h, registerErrorHandler, reportError, Suspense } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import type { Middleware } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { createServer } from '@pyreon/zero/server'
import { describe, expect, it, vi } from 'vitest'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const heard: string[] = []
const idOf = (req: Request) => req.headers.get('x-id') ?? '?'
const delayOf = (req: Request) => Number(req.headers.get('x-delay') ?? 0)

/** Middleware registers a reporter tagged with this request's id. */
const tagErrors: Middleware = (ctx) => {
  const id = idOf(ctx.req)
  registerErrorHandler((err) => heard.push(`${id} heard ${err.component}`))
}

/** Reports an error in the page render (after an await, so requests overlap). */
const Boom = (props: { id: string }) => {
  reportError({ component: `render-${props.id}`, phase: 'render', error: new Error('x'), timestamp: 0 })
  // An effect that throws: reaches the handlers through the reactivity bridge.
  effect(() => {
    throw new Error(`effect-${props.id}`)
  })

  return h('p', null, props.id)
}

let currentId = (): string => '?'

const Page: ComponentFn = (async () => {
  const id = currentId()
  await sleep(Number(id.split(':')[1] ?? 0))

  return h(Boom, { id: id.split(':')[0]! })
}) as unknown as ComponentFn

/** Reports only late in a streamed body (inside a Suspense boundary). */
const LateBoom: ComponentFn = (async () => {
  const id = currentId()
  await sleep(5)

  return h(Boom, { id: `late-${id.split(':')[0]!}` })
}) as unknown as ComponentFn

const StreamPage: ComponentFn = () => h(Suspense, { fallback: h('i', null, 'wait') }, h(LateBoom, null))

const App = () => h(RouterView, null)

const routes = [
  { path: '/', component: Page },
  { path: '/late', component: StreamPage },
]

// The page learns its id from its request (no locals: keep it cacheable-neutral).
import { currentRequest } from '@pyreon/server'
currentId = () => {
  const r = currentRequest()

  return r ? `${idOf(r)}:${delayOf(r)}` : '?'
}

const ENTRIES = {
  'createHandler string': () => createHandler({ App, routes, middleware: [tagErrors] }),
  'createHandler stream': () => createHandler({ App, routes, mode: 'stream', middleware: [tagErrors] }),
  'zero ssr string': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } }, middleware: [tagErrors] }),
  'zero ssr stream': () => createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'stream' } }, middleware: [tagErrors] }),
} as const

const visit = (path: string, id: string, delay: number) =>
  new Request(`http://x${path}`, { headers: { 'x-id': id, 'x-delay': String(delay) } })

describe.each(Object.keys(ENTRIES) as (keyof typeof ENTRIES)[])('%s', (entry) => {
  it.each(['/', '/late'])('%s: a middleware handler hears its own page errors only, overlapping, and is gone after', async (path) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    heard.length = 0
    const handler = ENTRIES[entry]()
    await Promise.all([visit(path, 'a', 20), visit(path, 'b', 0)].map(async (r) => (await handler(r)).text()))
    const tag = path === '/late' ? 'late-' : ''
    expect([...heard].sort()).toEqual(
      [`a heard render-${tag}a`, `a heard Effect`, `b heard render-${tag}b`, `b heard Effect`].sort(),
    )
    heard.length = 0
    reportError({ component: 'after', phase: 'render', error: new Error('after'), timestamp: 0 })
    expect(heard).toEqual([])
    vi.restoreAllMocks()
  })
})

describe('a render an API route runs is part of its request', () => {
  it('the handler registered in middleware hears the nested render and is gone after', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    heard.length = 0
    const handler = createServer({
      routes,
      config: { mode: 'ssr', ssr: { mode: 'string' } },
      middleware: [tagErrors],
      apiRoutes: [
        {
          pattern: '/api/mail',
          module: {
            GET: async () => {
              await renderToString(h(Boom, { id: 'mail' }))
              return Response.json({ ok: true })
            },
          },
        },
      ],
    })
    await Promise.all([visit('/api/mail', 'a', 0), visit('/', 'b', 5)].map(async (r) => (await handler(r)).text()))
    expect([...heard].sort()).toEqual(['a heard Effect', 'a heard render-mail', 'b heard Effect', 'b heard render-b'])
    heard.length = 0
    reportError({ component: 'after', phase: 'render', error: new Error('after'), timestamp: 0 })
    expect(heard).toEqual([])
    vi.restoreAllMocks()
  })
})
