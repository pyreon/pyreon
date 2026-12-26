/**
 * `vite-answer-headers.ts` on real servers: whatever way an answer starts, the
 * headers it has itself are known before ours are added, and all of them arrive.
 */
import type { RequestListener, ServerResponse } from 'node:http'
import { createServer, get } from 'node:http'
import { connect, createServer as createHttp2Server } from 'node:http2'
import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { missingAt, resolveSecurity } from '../security-headers'
import type { SecurityPlan } from '../security-headers'
import { addWhenAnswered } from '../vite-answer-headers'

type Received = Record<string, string | string[] | undefined>
type Server = { name: string; answer: (listener: RequestListener) => Promise<{ status: number; message?: string | undefined; headers: Received; body: string }> }

const SERVERS: Server[] = [
  {
    name: 'http',
    answer: async (listener) => {
      const server = createServer(listener)
      await new Promise<void>((done) => void server.listen(0, '127.0.0.1', done))
      try {
        return await new Promise((resolve, reject) => {
          get({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', agent: false }, (res) => {
            let body = ''
            res.setEncoding('utf8').on('data', (text: string) => (body += text))
            res.on('end', () => resolve({ status: res.statusCode as number, message: res.statusMessage, headers: res.headers, body }))
          }).on('error', reject)
        })
      } finally {
        await new Promise((done) => server.close(done))
      }
    },
  },
  {
    name: 'http2',
    answer: async (listener) => {
      const server = createHttp2Server(listener as unknown as Parameters<typeof createHttp2Server>[0])
      await new Promise<void>((done) => void server.listen(0, '127.0.0.1', done))
      const client = connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
      try {
        return await new Promise((resolve, reject) => {
          client.on('error', reject)
          const stream = client.request({ ':path': '/' })
          let received: Received = {}
          let body = ''
          stream.on('response', (headers) => (received = headers as Received))
          stream.setEncoding('utf8').on('data', (text: string) => (body += text))
          stream.on('end', () => resolve({ status: Number(received[':status']), headers: received, body }))
          stream.on('error', reject)
        })
      } finally {
        client.close()
        await new Promise((done) => server.close(done))
      }
    },
  },
]

/** The ways an answer starts, each with `own` as its headers. */
const STARTS: [string, (res: ServerResponse, own: Record<string, string>) => void][] = [
  ['setHeader, then end()', (res, own) => {
    res.statusCode = 201
    for (const [name, value] of Object.entries(own)) res.setHeader(name, value)
    res.end('body')
  }],
  ['setHeader, then write()', (res, own) => {
    res.statusCode = 201
    for (const [name, value] of Object.entries(own)) res.setHeader(name, value)
    res.write('bo')
    res.end('dy')
  }],
  ['setHeader, then flushHeaders()', (res, own) => {
    res.statusCode = 201
    for (const [name, value] of Object.entries(own)) res.setHeader(name, value)
    res.flushHeaders()
    res.end('body')
  }],
  ['writeHead with an object', (res, own) => void res.writeHead(201, own).end('body')],
  ['writeHead with a message and an object', (res, own) => void res.writeHead(201, 'Made', own).end('body')],
  ['writeHead with a list', (res, own) => void res.writeHead(201, Object.entries(own).flat()).end('body')],
  ['writeHead with a list of pairs', (res, own) => void res.writeHead(201, Object.entries(own) as unknown as string[]).end('body')],
]

const LIST = resolveSecurity({ security: { frame: ['https://partner.example'] } }) as SecurityPlan
const DENY = resolveSecurity({}) as SecurityPlan
const at = (plan: SecurityPlan) => (own: Headers) => missingAt(plan, new URL('http://localhost/'), own)

describe.each(SERVERS)('$name: headers for an answer that is not ours', ({ answer }) => {
  it.each(STARTS)('%s: an own X-Frame-Options decides framing alone', async (_name, start) => {
    const { status, headers, body } = await answer((_req, res) => {
      addWhenAnswered(res, at(DENY))
      start(res, { 'X-Frame-Options': 'SAMEORIGIN', 'X-Own': 'yes' })
    })
    expect([status, body, headers['x-own'], headers['x-frame-options']]).toEqual([201, 'body', 'yes', 'SAMEORIGIN'])
    expect(headers['content-security-policy']).toBe("object-src 'none'; form-action 'self'; base-uri 'self'")
    expect(headers['x-content-type-options']).toBe('nosniff')
  })

  it.each(STARTS)('%s: a frame list goes beside an own policy', async (_name, start) => {
    const { headers } = await answer((_req, res) => {
      addWhenAnswered(res, at(LIST))
      start(res, { 'content-security-policy': "default-src 'self'" })
    })
    expect(headers['content-security-policy']).toBe("default-src 'self', frame-ancestors https://partner.example")
  })

  it('a header given twice stays two', async () => {
    const { headers } = await answer((_req, res) => {
      addWhenAnswered(res, at(DENY))
      res.writeHead(200, ['Set-Cookie', 'a=1', 'set-cookie', 'b=2', 'Link', '</a>', 'Link', '</b>']).end()
    })
    expect(headers['set-cookie']).toEqual(['a=1', 'b=2'])
    expect(headers['link']).toBe('</a>, </b>')
    expect(headers['x-frame-options']).toBe('DENY')
  })

  it.each([
    ['a list', ['set-cookie', ['a=1', 'b=2'], 'x-own', 'yes']],
    ['a list of pairs', [['set-cookie', ['a=1', 'b=2']], ['x-own', 'yes']]],
    ['an object', { 'set-cookie': ['a=1', 'b=2'], 'x-own': 'yes' }],
  ])('%s with two values under one name', async (_name, own) => {
    const { headers } = await answer((_req, res) => {
      addWhenAnswered(res, at(DENY))
      res.writeHead(200, own as string[]).end()
    })
    expect([headers['set-cookie'], headers['x-own'], headers['x-frame-options']]).toEqual([['a=1', 'b=2'], 'yes', 'DENY'])
  })

  it('a second start is the error Node has for it', async () => {
    const second = async (ours: boolean): Promise<unknown> => {
      let thrown: unknown
      await answer((_req, res) => {
        if (ours) addWhenAnswered(res, at(DENY))
        res.writeHead(200)
        // http2 sends the head at once, http with the first byte of the body.
        res.write('x')
        try {
          res.writeHead(500, { 'X-Late': 'yes' })
        } catch (error) {
          thrown = error
        }
        res.end()
      })

      return thrown
    }
    const [ours, own] = [await second(true), await second(false)]
    expect((own as { code?: string }).code).toMatch(/^ERR_HTTP2?_HEADERS_SENT$/)
    expect(String(ours)).toBe(String(own))
  })
})

it('the message of the status line stays', async () => {
  const answer = SERVERS.find(({ name }) => name === 'http')!.answer
  const messageOf = async (start: (res: ServerResponse) => ServerResponse) =>
    (await answer((_req, res) => {
      addWhenAnswered(res, at(DENY))
      start(res).end()
    })).message
  expect(await messageOf((res) => res.writeHead(201, 'Made'))).toBe('Made')
  expect(await messageOf((res) => res.writeHead(201, 'Made', { 'X-Own': 'yes' }))).toBe('Made')
  expect(await messageOf((res) => res.writeHead(201, { 'X-Own': 'yes' }))).toBe('Created')
})
