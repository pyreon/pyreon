// @vitest-environment node
/**
 * Beside a page, `page.server.ts` is its server loader. In any other folder the name has no meaning of its own: it is a
 * module that only server code imports, like the `src/lib/email.server.ts` that create-zero writes. The app here has its
 * shape: an API route that loads it on demand, and a server loader that reaches it through another module.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../vite-plugin'
import { testCacheDir } from './vite-test-cache'

const FILES = {
  'index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'src/entry-client.ts': "import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n",
  'src/lib/email.server.ts': "export const sender = (): string => `sent by ${process.env.EMAIL_FROM_TEST ?? 'nobody'}`\n",
  'src/lib/account.ts': "import { sender } from './email.server'\nexport const account = () => ({ sender: sender() })\n",
  'src/routes/index.tsx': 'export default () => <p>home page</p>\n',
  'src/routes/inbox.tsx':
    "import { useLoaderData } from '@pyreon/router'\nexport default () => {\n  const data = useLoaderData<{ sender: string }>()\n  return <p>inbox: {data().sender}</p>\n}\n",
  'src/routes/inbox.server.ts': "import { account } from '../lib/account'\nexport const serverLoader = () => account()\n",
  'src/routes/api/email/welcome.ts':
    "export async function GET() {\n  const { sender } = await import('../../../lib/email.server')\n  return Response.json({ sender: sender() })\n}\n",
}

const API = '/api/email/welcome'
const SENT = 'sent by app@example.com'
let root: string

beforeAll(() => {
  // Inside the package, so that the app finds the packages of the repo.
  root = mkdtempSync(join(resolve(import.meta.dirname, '../..'), '.server-file-'))
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

const config = () => ({
  configFile: false as const,
  root,
  logLevel: 'silent' as const,
  resolve: { conditions: ['bun'] },
  plugins: [pyreon(), zeroPlugin({ mode: 'ssr', adapter: 'node' })],
})

/** Ask the built server in a process of its own: this one already has its `@pyreon/runtime-server`. */
function ask(path: string): string {
  const entry = pathToFileURL(join(root, 'dist/server/entry-server.js')).href
  const script = `const handler = (await import(${JSON.stringify(entry)})).default
process.stdout.write(await (await handler(new Request('http://localhost${path}'))).text())`

  return execFileSync('node', ['--input-type=module', '-e', script], {
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'production', EMAIL_FROM_TEST: 'app@example.com' },
  })
}

describe('a `.server.ts` file outside of src/routes', () => {
  it('is a module of the production server, and nothing of it is in the client build', async () => {
    await build({ cacheDir: testCacheDir(), ...config() })
    expect(JSON.parse(ask(API))).toEqual({ sender: SENT })
    expect(ask('/inbox')).toContain(SENT)
    const client = readdirSync(join(root, 'dist/client'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.js'))
    expect(client.length).toBeGreaterThan(0)
    for (const file of client) expect(readFileSync(join(root, 'dist/client', file), 'utf8'), file).not.toContain('sent by')
  }, 120_000)

  it('is a module of the dev server', async () => {
    const before = process.env.EMAIL_FROM_TEST
    process.env.EMAIL_FROM_TEST = 'app@example.com'
    const server = await createServer({ cacheDir: testCacheDir(), ...config(), server: { port: 0, host: '127.0.0.1', hmr: false } })
    try {
      await server.listen()
      const { port } = server.httpServer!.address() as AddressInfo
      const get = async (path: string): Promise<string> => (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: 'text/html' } })).text()
      expect(JSON.parse(await get(API))).toEqual({ sender: SENT })
      expect(await get('/inbox')).toContain(SENT)
    } finally {
      await server.close()
      if (before === undefined) delete process.env.EMAIL_FROM_TEST
      else process.env.EMAIL_FROM_TEST = before
    }
  }, 120_000)
})
