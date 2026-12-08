// @vitest-environment node
//
// #5012 isolation under load: 300 interleaved requests per mode, random
// visitors and random delays (a seeded PRNG, so a failure replays), through
// `createHandler` string and stream and zero `createServer` ssr and isr. Each
// middleware writes the visitor into a module-level store, query client and
// state-tree hook, and hands it to the page through `ctx.locals`. A response
// may name its own visitor only, and only through locals: the store, query
// and hook the page reads are its own, never the middleware's.
import { type ComponentFn, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler, useRequestLocals } from '@pyreon/server'
import { model } from '@pyreon/state-tree'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '../index'

const client = new QueryClient()
const useUser = defineStore('interleave-user', () => ({ id: signal('-') }))
const useTree = model({ state: { id: '-' } }).asHook('interleave-tree')

/** mulberry32: a tiny seeded PRNG. */
function prng(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const delayOf = (req: Request) => Number(req.headers.get('x-delay') ?? 0)

const mw: Middleware = async (ctx) => {
  const id = ctx.req.headers.get('x-id')
  await sleep(delayOf(ctx.req))
  if (id === null) return
  useUser().store.id.set(id)
  client.setQueryData(['me'], id)
  useTree().id.set(id)
  ctx.locals.id = id
  await sleep(delayOf(ctx.req) % 3)
  // A late write after the render began (S4/F2 shape).
  void sleep(1).then(() => useUser().store.id.set(`${id}-late`))
}

const Page: ComponentFn = () =>
  h(
    'p',
    null,
    `${String(useRequestLocals().id ?? '-')}|${useUser().store.id()}|${String(client.getQueryData(['me']) ?? '-')}|${useTree().id()}`,
  )

const routes = [{ path: '/q', component: Page, loader: async () => sleep(1) }]
const App = () => h(RouterView, null)

const MODES = {
  'createHandler string': () => createHandler({ App, routes, middleware: [mw] }),
  'createHandler stream': () => createHandler({ App, routes, mode: 'stream', middleware: [mw] }),
  'zero ssr': () => createServer({ routes, config: { mode: 'ssr' }, middleware: [mw] }),
  'zero isr': () => createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [mw] }),
} as const

describe.each(Object.keys(MODES) as (keyof typeof MODES)[])('%s: 300 interleaved requests', (mode) => {
  it('every response names its own visitor only, and only through locals', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const rand = prng(5012)
    const handler = MODES[mode]()
    const requests = Array.from({ length: 300 }, (_, i) => {
      const who = Math.floor(rand() * 4)
      const headers: Record<string, string> = { 'x-delay': String(Math.floor(rand() * 6)) }
      if (who > 0) headers['x-id'] = `v${who}-${i}`

      return new Request('http://x/q', { headers })
    })
    const bodies = await Promise.all(requests.map(async (r) => (await handler(r)).text()))
    const wrong: string[] = []
    bodies.forEach((body, i) => {
      const id = requests[i]!.headers.get('x-id')
      const expected = `<p>${id ?? '-'}|-|-|-</p>`
      if (!body.includes(expected)) wrong.push(`${String(id)}: ${body.match(/<p>[^<]*<\/p>/)?.[0] ?? body.slice(0, 80)}`)
    })
    warn.mockRestore()
    expect(wrong).toEqual([])
  }, 30_000)
})
