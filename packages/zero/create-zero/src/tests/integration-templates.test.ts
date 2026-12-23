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

const createClient = vi.fn((_url: string, _key: string, _options: ClientOptions) => ({ auth: {} }))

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
  vi.doMock('@supabase/supabase-js', () => ({ createClient }))
  vi.doMock('resend', () => ({
    Resend: class {
      emails = { send }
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
      const supabase = await load<SupabaseFile>(template, 'lib/supabase.server.ts')
      // No client exists until a request asks for one, and none is exported.
      expect(createClient).not.toHaveBeenCalled()
      expect(Object.keys(supabase).sort()).toEqual(['supabaseAuth', 'supabaseFor'])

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
    const supabase = await load<SupabaseFile>('dashboard', 'lib/supabase.server.ts')
    expect(supabase.supabaseAuth()).not.toBe(supabase.supabaseAuth())
    for (const [, , options] of createClient.mock.calls) {
      expect(options.auth).toMatchObject({ persistSession: false, autoRefreshToken: false })
    }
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

  it('links to the configured address in development', async () => {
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
