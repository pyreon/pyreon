// @vitest-environment node
import { getAmbientRequest } from '@pyreon/http'
import { AsyncLocalStorage } from 'node:async_hooks'
import v8 from 'node:v8'
import vm from 'node:vm'
import { computed, effect, effectScope, signal } from '@pyreon/reactivity'
import { runWithRequestContext } from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { createHttp } from '../client'
import { forwardHeaders } from '../middleware'
import { runWithRequest } from '../server'
import { toHttpResponse } from '../transport'

/** An effect or a listener runs with the request it was created in, for `@pyreon/http` too. */
type Wrap = (request: Request, fn: () => Promise<void>) => Promise<unknown>

const orders: [string, Wrap][] = [
  ['around the request', (request, fn) => runWithRequest(request, () => runWithRequestContext(fn, { request }))],
  ['inside the request', (request, fn) => runWithRequestContext(() => runWithRequest(request, fn), { request })],
]

/** A request of `user` that stays open until `end()`; `run` runs a function in it. */
const visit = async (user: string, wrap: Wrap) => {
  let end!: () => void
  let run!: <T>(fn: () => T) => T
  const done = wrap(new Request('http://localhost/', { headers: { cookie: user } }), () => {
    run = AsyncLocalStorage.snapshot()

    return new Promise<void>((resolve) => (end = resolve))
  })

  return { run, end: () => (end(), done) }
}

const who = (): string => getAmbientRequest()?.headers.get('cookie') ?? 'nobody'
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe.each(orders)('runWithRequest %s', (_name, wrap) => {
  it('a request that an effect sends again forwards the cookie of its own visitor', async () => {
    const sent: string[] = []
    const api = createHttp({
      baseUrl: 'http://localhost/api',
      use: [forwardHeaders(['cookie'])],
      transport: async (request) => {
        sent.push(request.headers.get('cookie') ?? 'nobody')

        return toHttpResponse(new Response('{}'), request)
      },
    })
    const version = signal(0)
    const longer = effectScope()
    const load = () => void (version(), api.get('/me').json())
    const startup = effect(load)
    const [anna, ben] = [await visit('anna', wrap), await visit('ben', wrap)]
    ben.run(() => longer.runInScope(() => effect(load)))
    await tick()
    expect(sent.splice(0)).toEqual(['nobody', 'ben'])
    anna.run(() => version.set(1))
    await tick()
    expect(sent.splice(0)).toEqual(['nobody', 'ben'])
    await ben.end()
    anna.run(() => version.set(2))
    await tick()
    expect(sent).toEqual(['nobody', 'nobody'])
    startup.dispose()
    longer.dispose()
    await anna.end()
  })

  it('a listener has it, and whoever writes keeps his own', async () => {
    const version = signal(0)
    const seen: string[] = []
    const [anna, ben] = [await visit('anna', wrap), await visit('ben', wrap)]
    ben.run(() => version.subscribe(() => seen.push(`ben in ${who()}`)))
    anna.run(() => {
      version.set(1)
      seen.push(`anna in ${who()}`)
    })
    expect(seen).toEqual(['ben in ben', 'anna in anna'])
    await Promise.all([anna.end(), ben.end()])
  })

  it.each([undefined, { equals: Object.is }])('a computed is evaluated again with it (%o)', async (options) => {
    const version = signal(0)
    const name = computed(() => `${who()} ${version()}`, options)
    const seen: string[] = []
    const [anna, ben] = [await visit('anna', wrap), await visit('ben', wrap)]
    ben.run(() => effect(() => void seen.push(name())))
    anna.run(() => version.set(1))
    expect(seen).toEqual(['ben 0', 'ben 1'])
    expect([anna.run(name), ben.run(name)]).toEqual(['anna 1', 'ben 1'])
    await Promise.all([anna.end(), ben.end()])
  })

  it('a callback that outlives its request does not keep it', async () => {
    const version = signal(0)
    const requests: WeakRef<Headers>[] = []
    for (let i = 0; i < 5; i++) {
      const ben = await visit('ben', wrap)
      ben.run(() => {
        requests.push(new WeakRef(getAmbientRequest()!.headers))
        version.subscribe(() => {})
      })
      await ben.end()
    }
    v8.setFlagsFromString('--expose-gc')
    const gc = vm.runInNewContext('gc') as () => void
    for (let i = 0; i < 5; i++) {
      await tick()
      gc()
    }
    // The last visit may still be on the stack of this test.
    expect(requests.filter((ref) => ref.deref() !== undefined).length).toBeLessThanOrEqual(1)
  })
})
