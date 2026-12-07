import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import type { LogEntry, LoggerConfig } from '../logger'
import { loggerMiddleware } from '../logger'

// #4997: the logger logged from a microtask scheduled when the middleware ran,
// before any response existed: no status, a duration of about 0. It now logs
// from the response hook `createServer` runs on every final response.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const routes: RouteRecord[] = [
  { path: '/', component: () => h('p', null, 'home') },
  {
    path: '/boom',
    component: () => {
      throw new Error('render failed')
    },
  },
]

function server(config: LoggerConfig = {}, extra: Middleware[] = [], ssrMode: 'string' | 'stream' = 'string') {
  return createServer({
    routes,
    config: { mode: 'ssr', ssr: { mode: ssrMode } },
    middleware: [loggerMiddleware({ colors: false, ...config }), ...extra],
    apiRoutes: [
      {
        pattern: '/api/slow',
        module: {
          GET: async () => {
            await sleep(30)

            return new Response('made', { status: 201 })
          },
        },
      },
      {
        pattern: '/api/fail',
        module: {
          GET: () => {
            throw new Error('api failed')
          },
        },
      },
    ],
  })
}

let log: ReturnType<typeof vi.spyOn>
let error: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  log.mockRestore()
  error.mockRestore()
})

const lines = () => log.mock.calls.map((c) => String(c[0]))

describe('loggerMiddleware', () => {
  it('logs the real status and a duration measured to the response', async () => {
    const entries: LogEntry[] = []
    const handler = server({ format: (e) => (entries.push({ ...e }), null) })
    const res = await handler(new Request('http://localhost/api/slow'))
    expect(res.status).toBe(201)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ method: 'GET', path: '/api/slow', status: 201 })
    expect(entries[0]?.duration).toBeGreaterThanOrEqual(25)
  })

  it('default line: method, path, status, duration', async () => {
    await server()(new Request('http://localhost/'))
    await server()(new Request('http://localhost/api/slow'))
    expect(lines()).toHaveLength(2)
    expect(lines()[0]).toMatch(/^ {2}GET {5}\/ 200 (<1ms|\d+ms)$/)
    expect(lines()[1]).toMatch(/^ {2}GET {5}\/api\/slow 201 \d+ms$/)
  })

  it('colours the status when colours are on', async () => {
    await server({ colors: true })(new Request('http://localhost/'))
    expect(lines()[0]).toContain('\x1b[32m200\x1b[0m')
  })

  it('a throwing API route is logged with its 500 and the error, through console.error', async () => {
    const entries: LogEntry[] = []
    const res = await server({ format: (e) => (entries.push({ ...e }), `${e.status}`) })(
      new Request('http://localhost/api/fail'),
    )
    expect(res.status).toBe(500)
    expect(entries[0]?.status).toBe(500)
    expect(((entries[0] as LogEntry).error as Error).message).toBe('api failed')
    const logged = error.mock.calls.find((c) => c[0] === '500')
    expect(logged?.[1]).toBe(entries[0]?.error)
    expect(log).not.toHaveBeenCalled()
  })

  it('a failing render is logged with its 500 and the error', async () => {
    const entries: LogEntry[] = []
    await server({ format: (e) => (entries.push({ ...e }), null) })(new Request('http://localhost/boom'))
    expect(entries[0]?.status).toBe(500)
    expect(((entries[0] as LogEntry).error as Error).message).toBe('render failed')
  })

  it('a middleware that throws after the logger is logged with its 500 and the error', async () => {
    const entries: LogEntry[] = []
    const handler = server({ format: (e) => (entries.push({ ...e }), null) }, [
      () => {
        throw new Error('auth down')
      },
    ])
    expect((await handler(new Request('http://localhost/'))).status).toBe(500)
    expect(entries[0]).toMatchObject({ status: 500 })
    expect(((entries[0] as LogEntry).error as Error).message).toBe('auth down')
  })

  it('ISR: a middleware the gate runs in front of the cache that throws is logged with its 500 and the error', async () => {
    const entries: LogEntry[] = []
    const handler = createServer({
      routes,
      config: { mode: 'isr', isr: { revalidate: 60 } },
      middleware: [
        loggerMiddleware({ format: (e) => (entries.push({ ...e }), null) }),
        () => {
          throw new Error('gate down')
        },
      ],
    })
    expect((await handler(new Request('http://localhost/'))).status).toBe(500)
    expect(entries[0]?.status).toBe(500)
    expect(((entries[0] as LogEntry).error as Error).message).toBe('gate down')
  })

  it('a streamed page is logged when the response is produced, without holding or reading its body', async () => {
    const entries: LogEntry[] = []
    const res = await server({ format: (e) => (entries.push({ ...e }), null) }, [], 'stream')(
      new Request('http://localhost/'),
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]?.status).toBe(200)
    expect(res.bodyUsed).toBe(false)
    expect(await res.text()).toContain('<p>home</p>')
  })

  it('records the client socket address when the adapter supplied one', async () => {
    const entries: LogEntry[] = []
    const req = new Request('http://localhost/')
    ;(req as unknown as Record<symbol, string>)[Symbol.for('pyreon.remoteAddress')] = '10.0.0.1'
    await server({ format: (e) => (entries.push({ ...e }), null) })(req)
    expect(entries[0]?.ip).toBe('10.0.0.1')
  })

  it('a format that returns null logs nothing', async () => {
    await server({ format: () => null })(new Request('http://localhost/'))
    expect(log).not.toHaveBeenCalled()
  })

  it('skips internal and configured paths, and level none logs nothing', async () => {
    await server()(new Request('http://localhost/__vite'))
    await server({ skip: ['/health'] })(new Request('http://localhost/health'))
    await server({ level: 'none' })(new Request('http://localhost/'))
    expect(log).not.toHaveBeenCalled()
  })

  it('logs once per request, and nothing when no response hook runs (a hand-called middleware)', async () => {
    const mw = loggerMiddleware({ colors: false })
    await mw({
      req: new Request('http://localhost/x'),
      url: new URL('http://localhost/x'),
      path: '/x',
      headers: new Headers(),
      locals: {},
    })
    await sleep(5)
    expect(log).not.toHaveBeenCalled()
  })
})
