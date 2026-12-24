/**
 * What the scaffolded Supabase and email integrations do, on the generated
 * files. `scripts/scaffold-smoke-dashboard.ts` runs the same app as a production
 * build with the real clients; here the clients are stand-ins.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { scaffold } from '../scaffold'
import type { ProjectConfig } from '../templates'
import { importableTsx } from './generated-tsx'

const root = mkdtempSync(join(tmpdir(), 'cz-integrations-'))

const load = <T>(template: string, file: string): Promise<T> =>
  import(/* @vite-ignore */ join(root, template, 'src', file)) as Promise<T>

interface ClientOptions {
  accessToken?: () => Promise<string | null>
  auth?: Record<string, unknown>
}

/** Refuses what the real `createClient` refuses, with its words. */
const createClient = vi.fn((url: string, key: string, _options: ClientOptions) => {
  if (!url) throw new Error('supabaseUrl is required.')
  if (!/^https?:\/\//i.test(url)) throw new Error('Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.')
  if (!key) throw new Error('supabaseKey is required.')

  return { auth: {} }
})

const setSupabase = (url: string, anonKey: string): void => {
  vi.stubEnv('SUPABASE_URL', url)
  vi.stubEnv('SUPABASE_ANON_KEY', anonKey)
}

const send = vi.fn(async (_email: { to: string; html: string }) => ({
  data: { id: 'email-1' },
  error: null,
}))

beforeAll(async () => {
  for (const template of ['app', 'dashboard'] as const) {
    const config: ProjectConfig = {
      name: template,
      targetDir: join(root, template),
      template,
      renderMode: 'ssr-stream',
      adapter: 'node',
      features: [],
      integrations: ['supabase', 'email'],
      packageStrategy: 'individual',
      compat: 'none',
      aiTools: [],
      lint: false,
      typedRoutes: false,
    }
    await scaffold(config)
    importableTsx(config.targetDir)
  }
  // What the layout imports to draw itself; the tests only call its middleware.
  vi.doMock('@pyreon/router', () => ({ redirect: vi.fn(), RouterView: 'RouterView', useLoaderData: vi.fn() }))
  vi.doMock('@pyreon/zero/link', () => ({ Link: 'Link' }))
  vi.doMock('@pyreon/zero/color-mode', () => ({ ColorModeToggle: 'ColorModeToggle' }))
  vi.doMock('@supabase/supabase-js', () => ({ createClient }))
  vi.doMock('resend', () => ({
    // Refuses what the real client refuses, with its words.
    Resend: class {
      emails = { send }

      constructor(key?: string) {
        if (!key) throw new Error('Missing API key. Pass it to the constructor `new Resend("re_123")`')
      }
    },
  }))
  vi.doMock('@pyreon/document', () => ({ render: async (node: unknown) => JSON.stringify(node) }))
  vi.doMock('@pyreon/document-primitives', () => ({
    extractDocNode: (template: () => unknown) => template(),
    ...Object.fromEntries(
      ['DocDocument', 'DocPage', 'DocSection', 'DocHeading', 'DocText', 'DocSpacer'].map((n) => [
        n,
        n,
      ]),
    ),
  }))
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

afterAll(() => {
  vi.doUnmock('@supabase/supabase-js')
  vi.doUnmock('resend')
  vi.doUnmock('@pyreon/document')
  vi.doUnmock('@pyreon/document-primitives')
  rmSync(root, { recursive: true, force: true })
})

describe('supabase integration', () => {
  interface SupabaseFile {
    supabaseFor(request: Request | undefined): unknown
    supabaseAuth(): unknown
  }
  const request = (headers: Record<string, string>): Request =>
    new Request('https://app.example.com/', { headers })

  it.each([
    ['dashboard', { cookie: 'sid=alice' }, { cookie: 'sid=bob' }],
    ['app', { authorization: 'Bearer alice' }, { authorization: 'Bearer bob' }],
  ])(
    '%s: builds one client per request, with that visitor’s token',
    async (template, alice, bob) => {
      setSupabase('https://project.supabase.co', 'anon-key')
      const supabase = await load<SupabaseFile>(template, 'lib/supabase.server.ts')
      // No client exists until a request asks for one, and none is exported.
      expect(createClient).not.toHaveBeenCalled()
      expect(Object.keys(supabase).sort()).toEqual(['supabaseAuth', 'supabaseFor', 'supabaseProblem'])

      const clients = [alice, bob, {}].map((headers) => supabase.supabaseFor(request(headers)))
      clients.push(supabase.supabaseFor(undefined))
      expect(new Set(clients).size).toBe(4)
      const tokens = await Promise.all(
        createClient.mock.calls.map(([, , options]) => options.accessToken?.()),
      )
      expect(tokens).toEqual(['alice', 'bob', null, null])
    },
  )

  it('builds a new client for each auth call, with nothing kept or refreshed', async () => {
    setSupabase('https://project.supabase.co', 'anon-key')
    const supabase = await load<SupabaseFile>('dashboard', 'lib/supabase.server.ts')
    expect(supabase.supabaseAuth()).not.toBe(supabase.supabaseAuth())
    for (const [, , options] of createClient.mock.calls) {
      expect(options.auth).toMatchObject({ persistSession: false, autoRefreshToken: false })
    }
  })
})

/** Supabase is chosen, and the project has just been created. */
describe('dashboard with Supabase, before its keys are set', () => {
  type Handler = (ctx: { request: Request }) => Promise<Response>
  interface Layout {
    middleware(ctx: { req: Request; headers: Headers }): Promise<Response | undefined>
  }

  const credentials = (): { request: Request } => ({
    request: new Request('http://localhost:5173/api/signin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'me@example.com', password: 'correct horse' }),
    }),
  })
  const withOldCookie = (path: string, method = 'GET'): Request =>
    new Request(`http://localhost:5173${path}`, { method, headers: { cookie: 'sid=from-an-earlier-project' } })

  const incomplete = [
    ['neither is set', '', ''],
    ['the address is missing', '', 'anon-key'],
    ['the key is missing', 'https://project.supabase.co', ''],
    ['the address is only a name', 'my-project', 'anon-key'],
    ['the address is not complete', 'https://', 'anon-key'],
    ['the address has one slash', 'https:/project.supabase.co', 'anon-key'],
  ] as const

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(incomplete)('%s: signing in and signing up say what to set, and where', async (_case, url, anonKey) => {
    setSupabase(url, anonKey)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const name of ['signin', 'signup']) {
      const { POST } = await load<{ POST: Handler }>('dashboard', `routes/api/${name}.ts`)
      const res = await POST(credentials())
      expect(res.status).toBe(503)
      expect(res.headers.get('set-cookie')).toBeNull()
      const { error } = (await res.json()) as { error: string }
      for (const word of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', '.env.local']) expect(error).toContain(word)
    }
    expect(log).toHaveBeenCalledTimes(2)
  })

  it.each(incomplete)('%s: nobody is signed in, whatever cookie the browser has', async (_case, url, anonKey) => {
    setSupabase(url, anonKey)
    const { GET: session } = await load<{ GET: Handler }>('dashboard', 'routes/api/session.ts')
    expect(await (await session({ request: withOldCookie('/api/session') })).json()).toEqual({ session: null })

    const { middleware } = await load<Layout>('dashboard', 'routes/app/_layout.tsx')
    const refused = await middleware({ req: withOldCookie('/app/dashboard'), headers: new Headers() })
    expect([refused?.status, refused?.headers.get('location')]).toEqual([302, '/login'])

    const { POST: signout } = await load<{ POST: Handler }>('dashboard', 'routes/api/signout.ts')
    const out = await signout({ request: withOldCookie('/api/signout', 'POST') })
    expect([out.status, out.headers.get('location')]).toEqual([303, '/'])
    expect(out.headers.get('set-cookie')).toMatch(/^sid=; .*Max-Age=0/)
  })

  it('tells a visitor of a deployed app nothing about the settings, and the server’s log everything', async () => {
    setSupabase('', '')
    vi.stubEnv('NODE_ENV', 'production')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { POST } = await load<{ POST: Handler }>('dashboard', 'routes/api/signin.ts')
    const res = await POST(credentials())
    expect(res.status).toBe(503)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(await res.json()).toEqual({ error: 'Signing in is not available right now.' })
    expect(log).toHaveBeenCalledWith(expect.stringContaining('SUPABASE_ANON_KEY'))
  })

  it('offers no demo account: Supabase does not have one', async () => {
    expect(await load('dashboard', 'lib/demo-account.ts')).toMatchObject({ demoAccount: undefined })
  })
})

describe('email integration', () => {
  interface WelcomeRoute {
    GET(ctx: { url: URL; request: Request }): Promise<Response>
  }
  const welcome = async (origin: string): Promise<Response> => {
    const { GET } = await load<WelcomeRoute>('dashboard', 'routes/api/email/welcome.ts')
    const url = new URL('/api/email/welcome?to=me@example.com', origin)

    return GET({ url, request: new Request(url) })
  }

  it('has no welcome route outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect((await welcome('https://app.example.com')).status).toBe(404)
    expect(send).not.toHaveBeenCalled()
  })

  it('says what to set, and where, when the key is missing', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    const res = await welcome('http://localhost:5173')
    expect(res.status).toBe(502)
    const { error } = (await res.json()) as { error: string }
    for (const word of ['RESEND_API_KEY', '.env.local']) expect(error).toContain(word)
    expect(send).not.toHaveBeenCalled()
  })

  it('links to the configured address in development', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('APP_URL', 'https://app.example.com')
    expect((await welcome('http://other.example')).status).toBe(200)
    expect(send).toHaveBeenCalledTimes(1)
    const email = send.mock.calls[0]?.[0]
    expect(email?.to).toBe('me@example.com')
    expect(email?.html).toContain('https://app.example.com')
    expect(email?.html).not.toContain('other.example')
  })

  it('needs APP_URL in production', async () => {
    const { appUrl } = await load<{ appUrl(): string }>('dashboard', 'lib/email.server.ts')
    vi.stubEnv('APP_URL', '')
    expect(appUrl()).toBe('http://localhost:3000')
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => appUrl()).toThrow('APP_URL is not set')
    vi.stubEnv('APP_URL', 'https://app.example.com')
    expect(appUrl()).toBe('https://app.example.com')
  })
})
