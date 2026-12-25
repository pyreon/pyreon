import v8 from 'node:v8'
import vm from 'node:vm'
import type { ComponentFn } from '@pyreon/core'
import { h, Suspense } from '@pyreon/core'
import { effect, effectScope, renderEffect, signal, watch } from '@pyreon/reactivity'
import { redirect, RouterView } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createHandler, type HandlerOptions } from '../handler'

/**
 * However an answer ends, the effects of its request end with it, and an effect
 * the application keeps for longer no longer refers to the request.
 */
const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const source = signal(0)
const longer = effectScope()
let requests: WeakRef<object>[] = []

const Watcher: ComponentFn = () => {
  effect(() => void source())
  renderEffect(() => void source())
  watch(
    () => source(),
    () => {},
  )
  longer.runInScope(() => {
    effect(() => void source())
    renderEffect(() => void source())
    source.subscribe(() => {})
    source.direct(() => {})
  })

  return null
}

const Never = (() => new Promise(() => {})) as unknown as ComponentFn
const Later = (async () => (await tick(), h('p', null, 'later'))) as unknown as ComponentFn

const Fails: ComponentFn = () => {
  throw new Error('the page failed')
}

const Leaves: ComponentFn = () => redirect('/next')

const page =
  (...parts: ComponentFn[]): ComponentFn =>
  () =>
    h('main', null, h(Watcher, null), ...parts.map((part) => h(part, null)))

const waiting =
  (part: ComponentFn): ComponentFn =>
  () =>
    h(Suspense, { fallback: h('p', null, 'wait') }, h(part, null))

type Answer = (options: Partial<HandlerOptions> & { component?: ComponentFn }, init?: RequestInit) => Promise<Response>
const App: ComponentFn = () => h(RouterView, null)

const answer: Answer = ({ component = page(Later), ...options }, init) => {
  const request = new Request('http://localhost/', init)
  requests.push(new WeakRef(request))

  return createHandler({ App, routes: [{ path: '/', component }], clientEntry: '/entry-client.js', ...options })(request)
}

const read = async (response: Promise<Response>): Promise<void> => void (await (await response).text())

const endings: [string, () => Promise<unknown>][] = [
  ['a page', () => read(answer({ mode: 'string' }))],
  ['a stream', () => read(answer({ mode: 'stream' }))],
  ['a stream with a late boundary', () => read(answer({ mode: 'stream', component: page(waiting(Later)) }))],
  ['a stream nobody reads', () => answer({ mode: 'stream' })],
  [
    'a stream its reader cancels',
    async () => {
      const reader = (await answer({ mode: 'stream', component: page(waiting(Never)) })).body!.getReader()
      await reader.read()
      await reader.cancel()
    },
  ],
  [
    'a visitor who leaves',
    async () => {
      const leaving = new AbortController()
      const response = await answer({ mode: 'stream', component: page(waiting(Never)) }, { signal: leaving.signal })
      leaving.abort()
      await response.text().catch(() => {})
    },
  ],
  [
    'a boundary that takes too long',
    () => read(answer({ mode: 'stream', suspenseTimeoutMs: 2, component: page(waiting(Never)) })),
  ],
  ['a page that fails', () => read(answer({ mode: 'string', component: page(Later, Fails) }))],
  ['a stream that fails', () => read(answer({ mode: 'stream', component: page(Later, Fails) })).catch(() => {})],
  ['a page that redirects', () => read(answer({ mode: 'string', component: page(Leaves) }))],
  ['a stream that redirects', () => read(answer({ mode: 'stream', component: page(Leaves) }))],
  ['a stream that redirects late', () => read(answer({ mode: 'stream', component: page(Later, Leaves) }))],
  [
    'an answer of middleware',
    () => read(answer({ middleware: [() => (Watcher({}), new Response('hello'))] })),
  ],
]

describe.each(endings)('%s', (_name, run) => {
  // Not a spy: it would keep every error, and with it the frames it was thrown in.
  const { error, warn } = console
  beforeEach(() => {
    console.error = console.warn = () => {}
  })
  afterEach(() => {
    console.error = error
    console.warn = warn
  })

  test('leaves no effect and no request behind', async () => {
    requests = []
    const before = source.debug().subscriberCount
    for (let i = 0; i < 20; i++) await run()
    await tick(5)
    // An effect, a renderEffect and a listener of the application for each.
    expect(source.debug().subscriberCount - before).toBe(60)
    expect(requests).toHaveLength(20)
    v8.setFlagsFromString('--expose-gc')
    const gc = vm.runInNewContext('gc') as () => void
    for (let i = 0; i < 6; i++) {
      await tick()
      gc()
    }
    // The last one may still be on the stack.
    expect(requests.filter((ref) => ref.deref() !== undefined).length).toBeLessThan(2)
  })
})
