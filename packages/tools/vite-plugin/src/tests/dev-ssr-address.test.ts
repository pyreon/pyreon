/**
 * The address the server entry of `pyreon({ ssr: { entry } })` answers in
 * `vite dev`: the one the browser asked for, as after a build. Through a real
 * Vite server, because Vite's own middlewares run before the plugin's and may
 * rewrite `req.url`.
 */
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type InlineConfig, type Plugin, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import pyreon from '../index'

/** Answers with the address it was asked for, in a page with a relative script. */
const ENTRY = `export const handler = (request) => {
  const { pathname, search } = new URL(request.url)
  if (pathname === '/api/user') return Response.json({ name: 'Ada' })
  if (pathname === '/bytes') return new Response(new Uint8Array([0, 255, 128]), { headers: { 'content-type': 'image/png' } })
  const status = pathname.endsWith('/gone') ? 404 : 200
  const page = '<html><head></head><body><p>page ' + pathname + search + '</p><script type="module">import "/entry.js"</script></body></html>'

  return new Response(page, {
    status,
    headers: { 'content-type': 'text/html', 'content-length': String(page.length) },
  })
}
`

let folder = ''
let vite: ViteDevServer | undefined
let http: Server | undefined

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-dev-address-')))
  writeFileSync(join(folder, 'package.json'), '{ "name": "app", "type": "module" }')
  writeFileSync(join(folder, 'index.html'), '<html><head></head><body>the file index.html</body></html>')
  writeFileSync(join(folder, 'about.html'), '<html><head></head><body>the file about.html</body></html>')
  writeFileSync(join(folder, 'entry.js'), 'export {}\n')
  writeFileSync(join(folder, 'server.js'), ENTRY)
})

afterEach(async () => {
  await vite?.close()
  await new Promise((closed) => (http ? http.close(closed) : closed(undefined)))
  vite = http = undefined
  rmSync(folder, { recursive: true, force: true })
})

type Get = (path: string, accept?: string) => Promise<{ status: number; text: string; bytes: number[] }>

async function serve(more: InlineConfig = {}, plugins: Plugin[] = []): Promise<Get> {
  vite = await createServer({
    root: folder,
    configFile: false,
    cacheDir: join(folder, '.vite'),
    logLevel: 'silent',
    plugins: [pyreon({ ssr: { entry: '/server.js' }, islands: false, lpih: false, projectContext: false }), ...plugins],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    ...more,
  })
  http = createHttpServer(vite.middlewares)
  await new Promise<void>((listening) => http!.listen(0, '127.0.0.1', listening))
  const { port } = http.address() as AddressInfo

  return async (path, accept = 'text/html,*/*') => {
    const answer = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept } })

    const bytes = new Uint8Array(await answer.arrayBuffer())

    return { status: answer.status, text: new TextDecoder().decode(bytes), bytes: [...bytes] }
  }
}

describe('the server entry answers the address that was asked for, beside an index.html', () => {
  it.each([
    ['/'],
    ['/about'],
    ['/about/'],
    ['/a/deep/page'],
    ['/search?q=red&page=2'],
    ['/?tab=1'],
  ])('%s', async (path) => {
    const { status, text } = await (await serve())(path)

    expect(text).toContain(`<p>page ${path}</p>`)
    expect(status).toBe(200)
    expect(text, "Vite's client is in the page").toContain('/@vite/client')
  })

  it('with the status that the entry gives', async () => {
    expect((await (await serve())('/gone')).status).toBe(404)
  })

  it.each(['spa', 'mpa', 'custom'] as const)("in an app that sets appType '%s'", async (appType) => {
    const get = await serve({ appType })

    expect((await get('/')).text).toContain('<p>page /</p>')
    expect((await get('/about?q=1')).text).toContain('<p>page /about?q=1</p>')
  })

  it('under a base, the whole address as in production', async () => {
    const get = await serve({ base: '/app/' })

    expect((await get('/app/')).text).toContain('<p>page /app/</p>')
    expect((await get('/app/about?q=1')).text).toContain('<p>page /app/about?q=1</p>')
  })

  it('the inline script of a page is served', async () => {
    const get = await serve({ base: '/app/' })
    for (const path of ['/app/', '/app/about', '/app/about?q=1']) {
      const { text } = await get(path)
      const src = /<script type="module" src="([^"]*html-proxy[^"]*)"/.exec(text)?.[1]?.replaceAll('&amp;', '&')
      expect(src, path).toBeDefined()
      const script = await get(src!, '*/*')
      expect(script.status, path).toBe(200)
      expect(script.text, path).toContain('entry.js')
    }
  })
})

describe('what is no page', () => {
  it('an answer of the entry that is no HTML arrives as it is', async () => {
    const get = await serve()

    expect((await get('/api/user', '*/*')).text).toBe('{"name":"Ada"}')
    expect((await get('/bytes', '*/*')).bytes).toEqual([0, 255, 128])
  })

  it.each([['/missing.png'], ['/missing.json']])('%s is not found', async (path) => {
    const { status, text } = await (await serve())(path, '*/*')

    expect(status).toBe(404)
    expect(text).not.toContain('index.html')
  })

  it('a file of the app is served by Vite', async () => {
    const { status, text } = await (await serve())('/entry.js', '*/*')

    expect(status).toBe(200)
    expect(text).toContain('export {}')
  })
})

describe('the type of the app', () => {
  it("is 'custom' in dev when the entry answers and nothing else was chosen", async () => {
    await serve()
    expect(vite!.config.appType).toBe('custom')
  })

  it.each([
    ['its config', { appType: 'mpa' as const }, []],
    ['a plugin', {}, [{ name: 'type-of-the-app', config: () => ({ appType: 'mpa' as const }) }]],
  ])('stays what %s sets', async (_what, config, plugins) => {
    await serve(config, plugins)
    expect(vite!.config.appType).toBe('mpa')
  })
})
