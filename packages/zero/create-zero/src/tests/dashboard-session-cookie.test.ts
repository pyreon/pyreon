/**
 * The `dashboard` template reads its session cookie by its exact name, and the
 * value as the browser has it. Runs the GENERATED `session-cookie.ts`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cookieNameCases, cookieValueCases } from '@pyreon/test-utils/cookie-names'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scaffold } from '../scaffold'

let dir = ''

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'cz-dash-cookie-'))
  await scaffold({
    name: 'dash-cookie',
    targetDir: dir,
    template: 'dashboard',
    renderMode: 'ssr-stream',
    adapter: 'node',
    features: [],
    integrations: [],
    packageStrategy: 'individual',
    compat: 'none',
    aiTools: [],
    lint: false,
    typedRoutes: false,
  })
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function readSessionId(cookie: string): Promise<string | undefined> {
  const lib = (await import(/* @vite-ignore */ join(dir, 'src/lib/session-cookie.ts'))) as {
    readSessionId: (request: Request) => string | undefined
  }

  return lib.readSessionId(new Request('https://app.test/', { headers: { cookie } }))
}

describe('dashboard template: session cookie', () => {
  it.each(cookieNameCases('sid'))('is read by its exact name: $title', async ({ header, expected }) => {
    expect(await readSessionId(header)).toBe(expected)
  })

  // A value that cannot be a session id is no session, never the next cookie's.
  it.each(cookieValueCases('sid'))('is read with its exact value: $title', async ({ header, expected, usable }) => {
    expect(await readSessionId(header)).toBe(usable ? expected : undefined)
  })
})
