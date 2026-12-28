/**
 * `zero dev` under a base path. Zero's middlewares run before Vite takes the
 * base off a request, so they see `/app/@vite/client`, `/app/api/…` and
 * `/app/about`: every address is answered there as it is at the root.
 */
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_BOOT_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const FIXTURE = resolve(import.meta.dirname, '.tmp-fixture-dev-base-path')
const IMPORT = /^\s*import\s(?:[^'"\n]*\sfrom\s)?["']([^"'\n]+)["']/gm

beforeAll(() => {
  cpSync(resolve(import.meta.dirname, 'fixture-build'), FIXTURE, { recursive: true })
  mkdirSync(join(FIXTURE, 'src/routes/api/files'), { recursive: true })
  writeFileSync(join(FIXTURE, 'src/entry-client.ts'), "import { routes } from 'virtual:zero/routes'\n\nexport const count = routes.length\n")
  const route = (file: string, source: string) => writeFileSync(join(FIXTURE, 'src/routes', file), `import { h } from '@pyreon/core'\n\n${source}\n`)
  route('api/files/[name].ts', "export const GET = () => new Response('route file')")
  route('about.ts', "export default () => h('p', null, 'rendered: about')")
  route('screen.ts', "export default () => h('p', null, 'rendered: ' + window.screen.width)")
  route('api/guide.tsx', "export default () => h('p', null, 'rendered: guide')")
  route('[handle].ts', `
export const middleware = ({ url }) => (url.pathname.endsWith('/@members') ? new Response('members only', { status: 403 }) : undefined)

export default () => h('p', null, 'rendered: a name')`)
})

afterAll(() => rm(FIXTURE, { recursive: true, force: true }))

describe.each([
  ['spa', '/'],
  ['spa', '/app/'],
  ['ssg', '/'],
  ['ssg', '/app/'],
  ['isr', '/'],
  ['isr', '/app/'],
  ['ssr', '/'],
  ['ssr', '/app-1.2/'],
] as const)("mode '%s', base '%s'", { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, (mode, base) => {
  let vite: ViteDevServer
  let origin: string

  beforeAll(async () => {
    vite = await createServer({
      cacheDir: testCacheDir(),
      root: FIXTURE,
      configFile: false,
      logLevel: 'silent',
      plugins: [
        pyreon(),
        ...zeroPlugin({ mode, base }),
        {
          name: 'own-answers',
          configureServer(server) {
            server.middlewares.use((req, res, next) => {
              if (req.url === `${base}api/own`) res.end(`plugin ${req.method}`)
              else if (req.url === `${base}@own-module`) res.end('plugin module')
              else next()
            })
          },
        },
      ],
      resolve: { conditions: ['bun'] },
      ssr: { resolve: { conditions: ['bun'] } },
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { port: 0, host: '127.0.0.1' },
    })
    await vite.listen()
    origin = new URL(vite.resolvedUrls?.local[0] ?? '').origin
  }, DEV_SERVER_BOOT_TIMEOUT_MS)

  afterAll(() => vite.close())

  /** As a browser asks for a script, and as `fetch` asks by default. */
  const ask = async (url: string, init: RequestInit = {}, accept = '*/*'): Promise<[string, number, string, string, string]> => {
    const res = await devFetch(origin + url, url, { ...init, headers: { accept } })

    return [url, res.status, res.headers.get('content-type')?.split(';')[0] ?? '', await res.text(), res.url.slice(origin.length)]
  }

  it('the browser gets every script of the page, and what the entry imports', async () => {
    const [, status, , html] = await ask(base)
    expect(status).toBe(200)
    const scripts = Array.from(html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g), ([, src]) => src ?? '')
    const entry = `${base}src/entry-client.ts`
    expect(scripts).toEqual(expect.arrayContaining([`${base}@vite/client`, entry]))

    const [, , , source] = await ask(entry)
    const imports = Array.from(source.matchAll(IMPORT), ([, from]) => from ?? '')
    expect(imports.join()).toContain('virtual:zero/routes')
    for (const url of [...scripts, ...imports]) expect((await ask(url)).slice(0, 3)).toEqual([url, 200, 'text/javascript'])
  })

  it('an API is reached: a route file, also with a dot in the URL, and one of a plugin', async () => {
    expect((await ask(`${base}api/files/report.csv`)).slice(1)).toEqual([200, 'text/plain', 'route file', `${base}api/files/report.csv`])
    for (const method of ['GET', 'POST']) expect((await ask(`${base}api/own`, { method })).slice(1, 4)).toEqual([200, '', `plugin ${method}`])
  })

  /** As a browser opens a page: the status, and what the server rendered (`shell` when that is left to the browser). */
  const open = async (path: string, init?: RequestInit): Promise<[number, string]> => {
    const [, status, , html] = await ask(base + path, init, 'text/html,*/*;q=0.8')
    const isShell = html.includes(`src="${base}src/entry-client.ts"`)

    return [status, /rendered: [\w ]+/.exec(html)?.[0] ?? (isShell ? 'shell' : html)]
  }
  const page = (text: string): [number, string] => [200, mode === 'ssr' ? `rendered: ${text}` : 'shell']

  it('a page is rendered in ssr, and left to the browser in the other modes', async () => {
    expect(await open('about')).toEqual(page('about'))
    expect((await open('nothing/here'))[0]).toBe(404)
  })

  it('the start page answers without the last slash, too: ssr renders it, the other modes send the browser on', async () => {
    const path = base.slice(0, -1)
    const [, status, , html, at] = await ask(`${path}?tab=2`, {}, 'text/html')
    expect([status, html.includes('Hello from the SSR post-step fixture')]).toEqual([200, mode === 'ssr'])
    expect(at).toBe(`${mode === 'ssr' && path !== '' ? path : base}?tab=2`)
  })

  it.skipIf(mode === 'ssr')('a page that needs the browser is never rendered on the server', async () => {
    expect(await open('screen')).toEqual([200, 'shell'])
  })

  it('a page under /api/ is a page, and takes no post', async () => {
    expect(await open('api/guide')).toEqual(page('guide'))
    expect((await open('api/guide', { method: 'POST' }))[0]).toBe(405)
  })

  it('an address with an @ is a page behind its gate, and a module for a script', async () => {
    expect(await open('@ada')).toEqual(page('a name'))
    expect(await open('@members')).toEqual([403, 'members only'])
    expect((await ask(`${base}@own-module`)).slice(1, 4)).toEqual([200, '', 'plugin module'])
    expect((await ask(`${base}@vite/client`, {}, 'text/html')).slice(1, 3)).toEqual([200, 'text/javascript'])
  })
})
