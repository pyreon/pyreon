import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebVitalMetric } from '../web-vitals'
import { reportWebVitals, sendToBeacon, webVitalsEndpoint } from '../web-vitals'

const metric: WebVitalMetric = {
  name: 'LCP', value: 1200, delta: 1200, rating: 'good', id: 'v1-1', path: '/', navigationType: 'navigate',
}
const post = (body: string, method = 'POST') => {
  const req = new Request('https://x.test/api/vitals', method === 'POST' ? { method, body } : { method })
  return { req, url: new URL(req.url) }
}

afterEach(() => vi.unstubAllGlobals())

describe('webVitalsEndpoint', () => {
  it('accepts a well-formed metric with 204', async () => {
    const seen: WebVitalMetric[] = []
    const res = await webVitalsEndpoint('/api/vitals', (m) => void seen.push(m))(post(JSON.stringify(metric)))
    expect(res!.status).toBe(204)
    expect(seen[0]!.name).toBe('LCP')
  })
  it('rejects malformed / wrong-method / oversize bodies and ignores other paths', async () => {
    const mw = webVitalsEndpoint('/api/vitals', () => {})
    expect((await mw(post('{nope')))!.status).toBe(400)
    expect((await mw(post(JSON.stringify({ ...metric, name: 'XSS' }))))!.status).toBe(400)
    expect((await mw(post(JSON.stringify({ ...metric, value: 'x' }))))!.status).toBe(400)
    expect((await mw(post(JSON.stringify({ ...metric, pad: 'x'.repeat(5000) }))))!.status).toBe(413)
    expect((await mw(post('', 'GET')))!.status).toBe(405)
    const other = new Request('https://x.test/other', { method: 'POST', body: '{}' })
    expect(await mw({ req: other, url: new URL(other.url) })).toBeUndefined()
  })
})

describe('webVitalsEndpoint — body size', () => {
  const KIB = new Uint8Array(1024).fill(32)

  /** A POST whose body arrives in 1 KiB chunks; `sent()` counts the chunks taken from it. */
  const streamed = (chunks: number, headers: Record<string, string> = {}) => {
    let sent = 0
    let cancelled = false
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (sent === chunks) return controller.close()
          sent++
          controller.enqueue(KIB)
        },
        cancel() {
          cancelled = true
        },
      },
      { highWaterMark: 0 },
    )
    const req = new Request('https://x.test/api/vitals', { method: 'POST', body, headers, duplex: 'half' } as RequestInit)

    return { ctx: { req, url: new URL(req.url) }, sent: () => sent, cancelled: () => cancelled }
  }

  it.each([
    ['without a Content-Length', {}],
    ['with a Content-Length smaller than the body', { 'content-length': '10' }],
  ])('stops reading once the body passes the limit, %s', async (_name, headers) => {
    const { ctx, sent, cancelled } = streamed(64, headers as Record<string, string>)
    const res = await webVitalsEndpoint('/api/vitals', () => {})(ctx)
    expect(res!.status).toBe(413)
    // 4 KiB fit, the fifth chunk passes the limit, and the other 59 are never taken.
    expect(sent()).toBe(5)
    expect(cancelled()).toBe(true)
  })

  it('answers a declared oversize without reading', async () => {
    const { ctx, sent } = streamed(64, { 'content-length': '65536' })
    const res = await webVitalsEndpoint('/api/vitals', () => {})(ctx)
    expect(res!.status).toBe(413)
    expect(sent()).toBe(0)
  })

  it('counts bytes, and takes a body of exactly the limit', async () => {
    const mw = webVitalsEndpoint('/api/vitals', () => {})
    const bodyOf = (bytes: number, fill: string) => {
      const empty = new TextEncoder().encode(JSON.stringify({ ...metric, pad: '' })).length
      const width = new TextEncoder().encode(fill).length

      return JSON.stringify({ ...metric, pad: fill.repeat(Math.floor((bytes - empty) / width)) })
    }
    expect((await mw(post(bodyOf(4096, 'x'))))!.status).toBe(204)
    expect((await mw(post(bodyOf(4097, 'x'))))!.status).toBe(413)
    // About 2050 characters, 6 KiB on the wire.
    expect((await mw(post(bodyOf(6144, '\u20ac'))))!.status).toBe(413)
  })
})

describe('webVitalsEndpoint — payload shape validation', () => {
  it('400s for non-object JSON, a non-finite value, and a missing id or path', async () => {
    const mw = webVitalsEndpoint('/api/vitals', () => {
      throw new Error('onMetric must not run for an invalid body')
    })
    for (const body of [
      'null',
      '42',
      '"LCP"',
      // JSON.parse turns 1e999 into Infinity — valid JSON, not a usable metric.
      JSON.stringify({ ...metric }).replace('1200,', '1e999,'),
      JSON.stringify({ ...metric, id: 7 }),
      JSON.stringify({ ...metric, path: undefined }),
    ]) {
      expect((await mw(post(body)))!.status, body).toBe(400)
    }
  })

  it('awaits an async onMetric and hands it the original request', async () => {
    const order: string[] = []
    let seenReq: Request | null = null
    const mw = webVitalsEndpoint('/api/vitals', async (m, req) => {
      await Promise.resolve()
      seenReq = req
      order.push(`metric:${m.name}`)
    })
    const ctx = post(JSON.stringify({ ...metric, name: 'CLS', value: 0.02 }))
    const res = await mw(ctx)
    order.push('responded')
    expect(res!.status).toBe(204)
    expect(order).toEqual(['metric:CLS', 'responded'])
    expect(seenReq).toBe(ctx.req)
  })
})

describe('sendToBeacon / server no-op', () => {
  it('falls back to fetch when navigator has no sendBeacon, and swallows a fetch rejection', async () => {
    vi.stubGlobal('navigator', {})
    const f = vi.fn(() => Promise.reject(new Error('offline')))
    vi.stubGlobal('fetch', f)
    expect(() => sendToBeacon('/v')(metric)).not.toThrow()
    expect(f).toHaveBeenCalledOnce()
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual(metric)
    expect(init.headers).toEqual({ 'content-type': 'application/json' })
    // Let the rejected promise settle: an unhandled rejection would fail the run.
    await new Promise((r) => setTimeout(r, 0))
  })

  it('uses navigator.sendBeacon when it accepts, else fetch keepalive', () => {
    const beacon = vi.fn(() => true)
    vi.stubGlobal('navigator', { sendBeacon: beacon })
    const f = vi.fn(() => Promise.resolve(new Response()))
    vi.stubGlobal('fetch', f)
    sendToBeacon('/v')(metric)
    expect(beacon).toHaveBeenCalledOnce()
    expect(f).not.toHaveBeenCalled()
    beacon.mockReturnValue(false)
    sendToBeacon('/v')(metric)
    expect(f).toHaveBeenCalledWith('/v', expect.objectContaining({ keepalive: true, method: 'POST' }))
  })
  it('reportWebVitals is a no-op without a DOM', () => {
    const stop = reportWebVitals(() => {})
    expect(typeof stop).toBe('function')
    stop()
  })
})
