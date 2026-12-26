/**
 * The browser half of `origin-boundary.test.ts`: the same table against the
 * page's own origin and URL parser, and redirects followed by the browser's
 * `fetch`.
 */
import { afterEach, describe, expect, inject, it } from 'vitest'
import { createHttp } from '../client'
import { bearer } from '../middleware'
import { toHttpResponse } from '../transport'
import type { HttpRequest } from '../types'
import { customSchemeCases, originCases } from './origin-cases'

async function sentRequest(baseUrl: string, path: string): Promise<HttpRequest> {
  let sent: HttpRequest | undefined
  await createHttp({
    baseUrl,
    use: [bearer(() => 't')],
    transport: async (request) => {
      sent = request

      return toHttpResponse(new Response('{}'), request)
    },
  }).get(path)

  return sent as HttpRequest
}

/** Where the browser would really send it. */
const target = (url: string): string => new URL(new Request(url).url).origin

describe('bearer in a page', () => {
  for (const { baseUrl, path, sent } of originCases(location.origin)) {
    it(`${JSON.stringify(path)} under ${baseUrl} ${sent ? 'carries the token' : 'goes without the token'}`, async () => {
      // `new Request` refuses a URL with a username; `new URL` reads it.
      const { url, headers } = await sentRequest(baseUrl, path)
      expect(headers.get('authorization')).toBe(sent ? 'Bearer t' : null)
      const origin = url.includes('@') ? new URL(url).origin : target(url)
      expect(origin === target(baseUrl)).toBe(sent)
    })
  }

  for (const { baseUrl, path, sent } of customSchemeCases) {
    it(`custom scheme: ${JSON.stringify(path)} under ${baseUrl} ${sent ? 'carries the token' : 'goes without the token'}`, async () => {
      const { headers } = await sentRequest(baseUrl, path)
      expect(headers.get('authorization')).toBe(sent ? 'Bearer t' : null)
    })
  }

  describe('with a <base href>', () => {
    const base = document.createElement('base')
    afterEach(() => base.remove())

    it('follows it, as fetch does', async () => {
      base.href = 'https://cdn.test/assets/'
      document.head.append(base)
      const { url, headers } = await sentRequest('/', '/users')
      expect(target(url)).toBe('https://cdn.test')
      expect(headers.get('authorization')).toBe('Bearer t')
      // The page's own origin is not the base's any more.
      const own = await sentRequest('/', `${location.origin}/users`)
      expect(own.headers.get('authorization')).toBeNull()
    })
  })
})

describe('redirects followed by the browser', () => {
  const { home, other } = inject('twoOrigins')
  const follow = (path: string) =>
    createHttp({ baseUrl: home, use: [bearer(() => 't')] })
      .get(path)
      .json<{ host: string; authorization: string | null }>()

  it('a redirect on the same origin keeps the token', async () => {
    expect(await follow('/to-self')).toMatchObject({ host: new URL(home).host, authorization: 'Bearer t' })
  })

  it('a redirect to another origin arrives without it', async () => {
    expect(await follow('/to-other')).toMatchObject({ host: new URL(other).host, authorization: null })
  })
})
