// @vitest-environment node
/**
 * A module-level `computed` over the current request: every page that shows it
 * is per visitor, so ISR stores none, whoever asks first and wherever the
 * value was read first.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import { createHandler, currentRequest } from '@pyreon/server'
import { describe, expect, it } from 'vitest'
import { createServer } from '../entry-server'
import { createISRHandler } from '../isr'

const visitor = computed(() => /sid=(\w+)/.exec(currentRequest()?.headers.get('cookie') ?? '')?.[1] ?? 'anonymous')
const greeting = computed(() => `hi ${visitor()}`)

const page = (read: () => string): ComponentFn => () => h('p', null, () => read())

const routes: RouteRecord[] = [
  { path: '/direct', component: page(visitor) },
  { path: '/over', component: page(greeting) },
  { path: '/twice', component: page(() => `${visitor()} ${greeting()}`) },
  { path: '/plain', component: page(() => 'plain') },
]

const App: ComponentFn = () => h(RouterView, null)

/** Reads the value before the page renders. */
const early = () => {
  greeting()
}

const handlers = (middleware: (() => void)[]) => ({
  'zero string': createServer({ routes, middleware, config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } } }),
  'zero stream': createServer({ routes, middleware, config: { mode: 'isr', ssr: { mode: 'stream' }, isr: { revalidate: 60 } } }),
  'createHandler string': createISRHandler(createHandler({ App, routes, middleware }), { revalidate: 60 }),
  'createHandler stream': createISRHandler(createHandler({ App, routes, middleware, mode: 'stream' }), { revalidate: 60 }),
})

const kinds = ['zero string', 'zero stream', 'createHandler string', 'createHandler stream'] as const

const shown = {
  '/direct': (v: string) => v,
  '/over': (v: string) => `hi ${v}`,
  '/twice': (v: string) => `${v} hi ${v}`,
}

describe.each(kinds)('%s', (kind) => {
  it.each([false, true])('no page is stored, on any visit (read in middleware first: %s)', async (first) => {
    const handler = handlers(first ? [early] : [])[kind]
    for (const [path, show] of Object.entries(shown)) {
      for (const sid of ['alice', 'bob', undefined, 'bob']) {
        const res = await handler(new Request(`http://x${path}`, sid ? { headers: { cookie: `sid=${sid}` } } : undefined))
        expect((await res.text()).match(/<p>([^<]*)<\/p>/)?.[1]).toBe(show(sid ?? 'anonymous'))
        expect(res.headers.get('x-isr-cache')).toBe('BYPASS')
        expect(res.headers.get('x-pyreon-per-visitor')).toBe('locals')
        expect(res.headers.get('cache-control') ?? '').not.toMatch(/public|s-maxage/)
      }
    }
  })

  it('a page that shows nothing of the request is stored', async () => {
    const handler = handlers([])[kind]
    await (await handler(new Request('http://x/plain'))).text()
    const res = await handler(new Request('http://x/plain'))
    await res.text()
    expect(res.headers.get('x-isr-cache')).toBe('HIT')
  })
})
