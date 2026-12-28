/** The redirects of zero's own middleware, for an app under a base and for one without. */
import type { Middleware } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { createPreviewHandler } from '../preview'
import { requireUser, sessionMiddleware } from '../session'
import { get, trees } from './data-request-gate.fixture'

const SECRET = 's'.repeat(32)
const TOKEN = 't'.repeat(32)

const serve = (base: string | undefined, middleware: Middleware[]) =>
  createServer({
    routes: trees().server,
    config: { mode: 'ssr', ssr: { mode: 'string' }, ...(base === undefined ? {} : { base }) },
    middleware,
  })

const locationOf = async (handler: ReturnType<typeof serve>, path: string): Promise<string | null> =>
  (await get(handler, path)).headers.get('location')

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('requireUser({ redirectTo })', () => {
  const signIn = (base: string | undefined, redirectTo: string) =>
    serve(base, [sessionMiddleware({ secret: SECRET }), requireUser({ redirectTo })])

  it.each([
    ['/login', '/app/login?next=%2Fapp%2Fopen%3Fa%3D1'],
    ['/login?from=gate', '/app/login?from=gate&next=%2Fapp%2Fopen%3Fa%3D1'],
    ['/app/login', '/app/login?next=%2Fapp%2Fopen%3Fa%3D1'],
    ['/application', '/app/application?next=%2Fapp%2Fopen%3Fa%3D1'],
    ['https://id.example.com/login', 'https://id.example.com/login?next=%2Fapp%2Fopen%3Fa%3D1'],
    ['//id.example.com/login', 'http://id.example.com/login?next=%2Fapp%2Fopen%3Fa%3D1'],
    // The way out of the app, to another path of the same host.
    ['http://localhost/login', 'http://localhost/login?next=%2Fapp%2Fopen%3Fa%3D1'],
  ])('under /app: %s leads to %s', async (redirectTo, location) => {
    expect(await locationOf(signIn('/app/', redirectTo), '/app/open?a=1')).toBe(location)
  })

  it('leads into the app for a request whose base a proxy removed', async () => {
    expect(await locationOf(signIn('/app/', '/login'), '/open')).toBe('/app/login?next=%2Fopen')
  })

  it.each([undefined, '/'])('without a base (%s) the path stays', async (base) => {
    expect(await locationOf(signIn(base, '/login'), '/open?a=1')).toBe('/login?next=%2Fopen%3Fa%3D1')
  })
})

describe('createPreviewHandler', () => {
  const PATH = '/app/api/preview'
  const preview = (base: string | undefined) => serve(base, [createPreviewHandler({ secret: SECRET, token: TOKEN, path: PATH })])

  describe.each([
    ['enter', `${PATH}?token=${TOKEN}`],
    ['exit', `${PATH}/exit?`],
  ])('%s', (_name, url) => {
    it.each([
      ['&redirect=/blog/draft', '/app/blog/draft', '/blog/draft'],
      ['&redirect=/app/blog/draft', '/app/blog/draft', '/app/blog/draft'],
      ['', '/app/', '/'],
      ['&redirect=', '/app/', '/'],
      ['&redirect=//evil.example/x', '/app/', '/'],
      ['&redirect=https://evil.example/x', '/app/', '/'],
    ])('%s leads to %s under /app, and to %s without a base', async (query, underBase, without) => {
      expect(await locationOf(preview('/app/'), url + query)).toBe(underBase)
      expect(await locationOf(preview(undefined), url + query)).toBe(without)
    })
  })
})
