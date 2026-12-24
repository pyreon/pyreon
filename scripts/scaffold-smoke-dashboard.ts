/**
 * The production check for a scaffolded `dashboard` with both integrations
 * (`scaffold-smoke.ts`, cell `cpa-smoke-dashboard-node-supabase`).
 *
 * A local server stands in for Supabase and Resend, so the BUILT app runs with
 * the real `@supabase/supabase-js` and `resend` clients and nothing leaves the
 * machine. The stand-in answers queries the way row-level security does: from
 * the token each request carries.
 */

import { type ChildProcess, spawn } from 'node:child_process'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

/** A backend a cell's built server talks to while its check runs. */
export interface SmokeBackend {
  /** Environment for the built server. */
  env: Record<string, string>
  /** The check, against the running server. */
  check(origin: string): Promise<void>
  close(): Promise<void>
}

const ANON_KEY = 'anon-key'
const VISITORS = ['alice', 'bob'] as const
type Visitor = (typeof VISITORS)[number]

export async function startDashboardBackend(projectDir: string): Promise<SmokeBackend> {
  const sessions = new Map<string, Visitor>()
  const emails: unknown[] = []
  const server = createServer((req, res) => void answer(req, res, sessions, emails))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const env = {
    SUPABASE_URL: url,
    SUPABASE_ANON_KEY: ANON_KEY,
    RESEND_API_KEY: 're_smoke',
    RESEND_BASE_URL: url,
    APP_URL: 'https://app.example.com',
  }

  return {
    env,
    async check(origin) {
      await checkVisitors(origin, sessions)
      await checkWelcomeEmail(origin, emails, projectDir)
      checkClientBundle(projectDir)
      await checkDevelopment(projectDir, env, emails)
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

async function answer(
  req: IncomingMessage,
  res: ServerResponse,
  sessions: Map<string, Visitor>,
  emails: unknown[],
): Promise<void> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const body = Buffer.concat(chunks).toString()
  const { pathname } = new URL(req.url ?? '/', 'http://localhost')
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
  const visitor = sessions.get(token)
  const json = (status: number, value: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  }

  if (pathname === '/auth/v1/token') {
    const { email } = JSON.parse(body) as { email: string }
    const name = email.split('@')[0] as Visitor
    const access = `token-${name}-${sessions.size}`
    sessions.set(access, name)

    return json(200, {
      access_token: access,
      refresh_token: `refresh-${name}`,
      token_type: 'bearer',
      expires_in: 3600,
      user: userOf(name),
    })
  }
  if (pathname === '/auth/v1/user') {
    return visitor ? json(200, userOf(visitor)) : json(401, { msg: 'invalid token' })
  }
  if (pathname === '/auth/v1/logout') {
    sessions.delete(token)
    res.writeHead(204).end()
    return
  }
  // The anon key is a valid token that owns no rows; an ended one is refused.
  if (pathname.startsWith('/rest/v1/')) {
    if (!visitor && token !== ANON_KEY) return json(401, { message: 'JWT expired' })
    if (!visitor) return json(200, [])

    return json(200, pathname.endsWith('/users') ? [userRow(visitor)] : [invoiceRow(visitor)])
  }
  if (pathname === '/emails') {
    emails.push(JSON.parse(body))

    return json(200, { id: 'email-1' })
  }
  json(404, { message: `smoke backend: unexpected ${req.method} ${pathname}` })
}

const userOf = (name: Visitor) => ({
  id: `id-${name}`,
  aud: 'authenticated',
  email: `${name}@example.com`,
})
const userRow = (name: Visitor) => ({
  ...userOf(name),
  name,
  role: 'member',
  created_at: '2026-04-01T00:00:00Z',
})
const invoiceNumber = (name: Visitor) => `INV-OF-${name.toUpperCase()}`
const invoiceRow = (name: Visitor) => ({
  id: `inv-${name}`,
  number: invoiceNumber(name),
  customer: { name: 'Acme', email: 'ap@acme.example', address: '1 Main St' },
  items: [{ description: 'Plan', qty: 1, unitPrice: 10 }],
  status: 'paid',
  issued_at: '2026-04-01T00:00:00Z',
})

/** Each visitor sees their own rows and nobody else's, in every order of requests. */
async function checkVisitors(origin: string, sessions: Map<string, Visitor>): Promise<void> {
  const page = '/app/invoices'
  const get = async (path: string, cookie?: string) => {
    const res = await fetch(`${origin}${path}`, {
      redirect: 'manual',
      headers: cookie ? { cookie } : {},
    })

    return {
      status: res.status,
      location: res.headers.get('location'),
      cache: res.headers.get('cache-control') ?? '',
      body: await res.text(),
    }
  }
  const paths = [page, `/_pyreon/data?path=${encodeURIComponent(page)}`]

  const expectOwnRows = async (name: Visitor, cookie: string): Promise<void> => {
    for (const path of paths) {
      const { status, cache, body } = await get(path, cookie)
      const seen = VISITORS.filter((v) => body.includes(invoiceNumber(v)))
      if (status !== 200 || seen.join() !== name) {
        throw new Error(
          `${path} for ${name}: expected 200 with only ${name}'s invoice, got ${status} with [${seen.join()}]`,
        )
      }
      // Kept nowhere, so the Back button asks the server again after signing out.
      if (!cache.includes('no-store')) {
        throw new Error(`${path} for ${name}: expected no-store, got "${cache}"`)
      }
    }
  }
  const expectSignedOut = async (when: string, cookie?: string): Promise<void> => {
    const [asPage, asData] = await Promise.all(paths.map((path) => get(path, cookie)))
    if (asPage?.status !== 302 || asPage.location !== '/login') {
      throw new Error(
        `${page} ${when}: expected a redirect to /login, got ${asPage?.status} ${asPage?.location}`,
      )
    }
    const redirect = JSON.parse(asData?.body ?? '{}') as {
      redirect?: { to?: string }
      data?: unknown
    }
    if (redirect.redirect?.to !== '/login' || redirect.data !== undefined) {
      throw new Error(
        `${page} data ${when}: expected only a redirect to /login, got ${asData?.body}`,
      )
    }
  }
  await expectSignedOut('before anyone signed in')
  const alice = await signIn(origin, 'alice')
  await expectOwnRows('alice', alice)
  await expectSignedOut('after another visitor signed in')
  const bob = await signIn(origin, 'bob')
  await expectOwnRows('alice', alice)
  await expectOwnRows('bob', bob)
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      i % 2 ? expectOwnRows('alice', alice) : expectOwnRows('bob', bob),
    ),
  )

  // Signing out ends that visitor's session at the backend, and only theirs.
  await fetch(`${origin}/api/signout`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: alice, origin },
  })
  if ([...sessions.values()].join() !== 'bob') {
    throw new Error(
      `after alice signed out: expected only bob's session, got [${[...sessions.values()].join()}]`,
    )
  }
  await expectSignedOut('after signing out', alice)
  await expectOwnRows('bob', bob)
}

async function signIn(origin: string, name: Visitor): Promise<string> {
  const res = await fetch(`${origin}/api/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${name}@example.com`, password: 'correct horse' }),
  })
  const cookie = /^sid=[^;]+/.exec(res.headers.get('set-cookie') ?? '')?.[0]
  if (!res.ok || !cookie) throw new Error(`sign-in as ${name}: ${res.status} ${await res.text()}`)

  return cookie
}

/**
 * The dev server gives server code the values in `.env.local`, as the project's
 * README says; before that file exists, the app says what to put into it.
 */
async function checkDevelopment(
  projectDir: string,
  env: Record<string, string>,
  emails: unknown[],
): Promise<void> {
  await withDevServer(projectDir, checkWithoutKeys)

  const file = join(projectDir, '.env.local')
  writeFileSync(
    file,
    Object.entries(env)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  )
  try {
    await withDevServer(projectDir, async (origin) => {
      await signIn(origin, 'alice')
      const res = await fetch(`${origin}/api/email/welcome?to=me@example.com`)
      const sent = JSON.stringify(emails)
      if (!res.ok || emails.length !== 1 || !sent.includes(env.APP_URL ?? '')) {
        throw new Error(
          `welcome email in development: ${res.status} ${await res.text()}, sent ${sent.slice(0, 300)}`,
        )
      }
    })
  } finally {
    rmSync(file, { force: true })
  }
}

/** With the real clients: nobody gets in, and each answer names the settings and their file. */
async function checkWithoutKeys(origin: string): Promise<void> {
  const signedIn = await fetch(`${origin}/api/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'me@example.com', password: 'correct horse' }),
  })
  const email = await fetch(`${origin}/api/email/welcome?to=me@example.com`)
  for (const [what, res, status, setting] of [
    ['sign-in', signedIn, 503, 'SUPABASE_URL'],
    ['welcome email', email, 502, 'RESEND_API_KEY'],
  ] as const) {
    const body = await res.text()
    if (res.status !== status || !body.includes(setting) || !body.includes('.env.local')) {
      throw new Error(`${what} without keys: expected ${status} naming ${setting} and .env.local, got ${res.status} ${body}`)
    }
  }
  if (signedIn.headers.has('set-cookie')) throw new Error('sign-in without keys set a cookie')

  // A cookie from another project on localhost opens nothing.
  const app = await fetch(`${origin}/app/invoices`, { redirect: 'manual', headers: { cookie: 'sid=old' } })
  if (app.status !== 302 || app.headers.get('location') !== '/login') {
    throw new Error(`/app/invoices without keys: expected a redirect to /login, got ${app.status}`)
  }
}

/** Runs `check` against the project's dev server, whose output an error then carries. */
async function withDevServer(
  projectDir: string,
  check: (origin: string) => Promise<void>,
): Promise<void> {
  // The port is picked by the system: listen, read it, close.
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => probe.once('listening', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))
  const child = spawn('bun', ['run', 'dev', '--port', String(port)], {
    cwd: projectDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  let output = ''
  const keep = (chunk: unknown): void => {
    output += String(chunk)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  child.once('error', keep)
  const origin = `http://localhost:${port}`

  try {
    await untilAnswering(`${origin}/login`, child)
    await check(origin)
  } catch (error) {
    throw new Error(`${(error as Error).message}\ndev server output:\n${output.slice(-3000)}`, {
      cause: error,
    })
  } finally {
    stopGroup(child)
  }
}

/** Ends a detached child and everything it started. */
function stopGroup(child: ChildProcess): void {
  if (!child.pid) return
  try {
    process.kill(-child.pid)
  } catch {
    // Already gone. Throwing here would hide the error that ended the check.
  }
}

async function untilAnswering(url: string, server: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (server.exitCode !== null) {
      throw new Error(`the dev server exited with code ${server.exitCode} before it answered`)
    }
    const answered = await fetch(url).then(
      (res) => res.ok,
      () => false,
    )
    if (answered) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${url} did not answer within 30 s`)
}

/** The welcome route is a development tool: a production build has no such page and sends nothing. */
async function checkWelcomeEmail(
  origin: string,
  emails: unknown[],
  projectDir: string,
): Promise<void> {
  for (const method of ['GET', 'POST']) {
    const res = await fetch(`${origin}/api/email/welcome?to=someone@example.com`, {
      method,
      headers: { origin },
    })
    await res.text()
    if (res.ok) {
      throw new Error(
        `${method} /api/email/welcome: expected no such route in production, got ${res.status}`,
      )
    }
  }
  if (emails.length > 0) {
    throw new Error(`a production build sent ${emails.length} email(s) from the welcome route`)
  }
  // Decided when the app is built, so it does not depend on the server's environment.
  const kept = builtFilesWith(join(projectDir, 'dist', 'server'), /Missing \?to=/)
  if (kept.length > 0) {
    throw new Error(`the welcome route is still in the server build: ${kept.join(', ')}`)
  }
}

/** The data layer and the auth layer stay on the server. */
function checkClientBundle(projectDir: string): void {
  const found = builtFilesWith(
    join(projectDir, 'dist', 'client'),
    /SUPABASE_URL|RESEND_API_KEY|signInWithPassword/,
  )
  if (found.length > 0) throw new Error(`server code in the client bundle: ${found.join(', ')}`)
}

function builtFilesWith(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.m?js$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => pattern.test(readFileSync(path, 'utf-8')))
}
