/**
 * @vitest-environment node
 *
 * `bearer()` and `forwardHeaders()` compare resolved origins. The table runs
 * where a server runs: with an inbound request in scope, and without one. The
 * browser half is `origin-boundary.browser.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHttp } from '../client'
import { bearer, forwardHeaders, refresh } from '../middleware'
import { runWithRequest } from '../server'
import { toHttpResponse } from '../transport'
import type { HttpMiddleware, HttpRequest, Transport } from '../types'
import { originCases } from './origin-cases'
import { startTwoOrigins, type TwoOrigins } from './two-origins'

const INBOUND = 'https://app.test'

/** Runs `path` and returns the request the transport was given. */
async function sentRequest(baseUrl: string, path: string, use: HttpMiddleware[]): Promise<HttpRequest> {
  let sent: HttpRequest | undefined
  const transport: Transport = async (request) => {
    sent = request

    return toHttpResponse(new Response('{}'), request)
  }
  await createHttp({ baseUrl, transport, use }).get(path)

  return sent as HttpRequest
}

const inbound = { url: `${INBOUND}/page?x=1`, headers: new Headers({ cookie: 'sid=1' }) }

describe('bearer keeps the token on the baseUrl origin', () => {
  for (const { baseUrl, path, sent } of originCases(INBOUND)) {
    it(`during a request: ${JSON.stringify(path)} under ${baseUrl} ${sent ? 'carries it' : 'goes without'}`, async () => {
      const request = await runWithRequest(inbound, () => sentRequest(baseUrl, path, [bearer(() => 't')]))
      expect(request.headers.get('authorization')).toBe(sent ? 'Bearer t' : null)
      // The table agrees with where the URL really points.
      expect(new URL(request.url).origin === new URL(baseUrl, INBOUND).origin).toBe(sent)
    })
  }

  // With no request in scope there is no own origin, so an absolute URL can
  // match only an absolute base.
  for (const { baseUrl, path, sent } of originCases('https://no-origin-here.test')) {
    const expected = sent && !(path.startsWith('https://no-origin-here.test') && baseUrl.startsWith('/'))
    it(`outside one: ${JSON.stringify(path)} under ${baseUrl} ${expected ? 'carries it' : 'goes without'}`, async () => {
      const request = await sentRequest(baseUrl, path, [bearer(() => 't')])
      expect(request.headers.get('authorization')).toBe(expected ? 'Bearer t' : null)
    })
  }

  it('refresh does not add the token to a request bearer left without one', async () => {
    const seen: (string | null)[] = []
    const api = createHttp({
      baseUrl: '/',
      throwHttpErrors: false,
      transport: async (request) => {
        seen.push(request.headers.get('authorization'))

        return toHttpResponse(new Response('', { status: 401 }), request)
      },
      use: [bearer(() => 't'), refresh({ refresh: async () => true })],
    })
    await runWithRequest(inbound, () => api.get('//other.test/users'))
    expect(seen).toEqual([null, null])
  })
})

describe('forwardHeaders keeps inbound headers on the inbound origin', () => {
  const forward = forwardHeaders(['cookie'])

  it.each([
    ['/users', 'sid=1'],
    [`${INBOUND}/users`, 'sid=1'],
    ['//other.test/users', null],
    ['/\\other.test/users', null],
    ['https://other.test/users', null],
  ])('%j', async (path, cookie) => {
    const request = await runWithRequest(inbound, () => sentRequest('/', path, [forward]))
    expect(request.headers.get('cookie')).toBe(cookie)
  })

  it('compares the URL an earlier middleware set, too', async () => {
    const retarget: HttpMiddleware = (request, next) => {
      request.url = '//other.test/users'

      return next()
    }
    const request = await runWithRequest(inbound, () => sentRequest('/', '/users', [retarget, forward]))
    expect(request.headers.get('cookie')).toBeNull()
  })
})

describe('redirects, over real sockets', () => {
  let origins: TwoOrigins
  beforeAll(async () => {
    origins = await startTwoOrigins()
  })
  afterAll(() => origins.close())

  const follow = (path: string) =>
    runWithRequest({ url: origins.home, headers: new Headers({ cookie: 'sid=1' }) }, () =>
      createHttp({ baseUrl: '/', use: [bearer(() => 't'), forwardHeaders(['cookie'])] })
        .get(path)
        .json<{ host: string; authorization: string | null; cookie: string | null }>(),
    )

  it('a redirect on the same origin keeps the credentials', async () => {
    expect(await follow('/to-self')).toEqual({
      host: new URL(origins.home).host,
      authorization: 'Bearer t',
      cookie: 'sid=1',
    })
  })

  it('a redirect to another origin arrives without them', async () => {
    expect(await follow('/to-other')).toEqual({
      host: new URL(origins.other).host,
      authorization: null,
      cookie: null,
    })
  })
})
