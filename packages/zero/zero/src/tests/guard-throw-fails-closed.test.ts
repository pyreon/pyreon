/**
 * #5102 through zero's production entry (`createServer`): a route guard (zero's
 * `export const guard` lowers to `beforeEnter`) or router route middleware that
 * THROWS on the server fails closed in every render mode, and the single-fetch
 * data endpoint runs the same guards before any server loader — so neither the
 * page nor `/_pyreon/data` hands out what the guards did not approve.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { useLoaderData } from '@pyreon/router'
import type { ServerErrorInfo } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import type { ZeroConfig } from '../types'

const Home: ComponentFn = () => h('p', null, 'home')

const Secret: ComponentFn = () => {
  const data = useLoaderData<{ secret: string }>()
  return h('h1', null, 'TOP-SECRET ', () => data()?.secret ?? '')
}

type Guard = NonNullable<RouteRecord['beforeEnter']>

const throwing: Guard = () => {
  throw new Error('auth service down')
}

function routes(guard: Guard, ran: { n: number }): RouteRecord[] {
  return [
    { path: '/', component: Home },
    {
      path: '/admin',
      component: Secret,
      beforeEnter: guard,
      loader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
    },
    {
      path: '/report',
      component: Secret,
      beforeEnter: guard,
      serverLoader: async () => {
        ran.n++
        return { secret: 'LOADER-DATA-42' }
      },
      hasServerLoader: true,
    } as RouteRecord,
  ]
}

const configs: Array<[string, ZeroConfig]> = [
  ['ssr string', { mode: 'ssr', ssr: { mode: 'string' } }],
  ['ssr stream', { mode: 'ssr', ssr: { mode: 'stream' } }],
  ['isr', { mode: 'isr', isr: { revalidate: 60 } }],
]

describe('zero createServer — a throwing guard fails closed', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  for (const [label, config] of configs) {
    it(`${label}: control — a passing guard serves the page and its data`, async () => {
      const ran = { n: 0 }
      const handler = createServer({ routes: routes(() => true, ran), config })
      const res = await handler(new Request('http://localhost/admin'))
      const body = await res.text()
      expect(res.status).toBe(200)
      expect(body).toContain('TOP-SECRET')
      expect(body).toContain('LOADER-DATA-42')
    })

    it(`${label}: the page answers 500 through onError, without content or data, uncached`, async () => {
      const ran = { n: 0 }
      const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
      const handler = createServer({
        routes: routes(throwing, ran),
        config,
        onError: (error, info) => void seen.push({ error, info }),
      })
      for (let i = 0; i < 2; i++) {
        const res = await handler(new Request('http://localhost/admin'))
        const body = await res.text()
        expect(res.status).toBe(500)
        expect(body).not.toContain('TOP-SECRET')
        expect(body).not.toContain('LOADER-DATA-42')
        expect(res.headers.get('Cache-Control')).toBe('no-store')
        // ISR stores nothing: the second request renders (and fails) again.
        expect(res.headers.get('x-isr-cache')).not.toBe('HIT')
      }
      expect(ran.n).toBe(0)
      expect(seen.map((s) => [s.info.phase, (s.error as Error).message])).toEqual([
        ['render', 'auth service down'],
        ['render', 'auth service down'],
      ])
    })
  }

  describe('the /_pyreon/data endpoint runs the target route guards first', () => {
    const data = (handler: (req: Request) => Promise<Response>) =>
      handler(new Request(`http://localhost/_pyreon/data?path=${encodeURIComponent('/report')}`))

    it('a passing guard answers the data', async () => {
      const ran = { n: 0 }
      const res = await data(createServer({ routes: routes(() => true, ran), config: configs[0]![1] }))
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('LOADER-DATA-42')
    })

    it('a cancelling guard answers 403 without running the loader', async () => {
      const ran = { n: 0 }
      const res = await data(createServer({ routes: routes(() => false, ran), config: configs[0]![1] }))
      expect(res.status).toBe(403)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.text()).not.toContain('LOADER-DATA-42')
      expect(ran.n).toBe(0)
    })

    it('a throwing guard answers a JSON 500 through onError without running the loader', async () => {
      const ran = { n: 0 }
      const seen: Array<{ error: unknown; info: ServerErrorInfo }> = []
      const res = await data(
        createServer({
          routes: routes(throwing, ran),
          config: configs[0]![1],
          onError: (error, info) => void seen.push({ error, info }),
        }),
      )
      expect(res.status).toBe(500)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(await res.json()).toEqual({ error: 'loader failed' })
      expect(ran.n).toBe(0)
      expect(seen.map((s) => (s.error as Error).message)).toEqual(['auth service down'])
    })
  })
})
