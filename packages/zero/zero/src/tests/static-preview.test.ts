// @vitest-environment node
/** What `vite preview` / `zero preview` answers for a static build, over a real socket (#5577). */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type InlineConfig, type Plugin, preview, type PreviewServer } from 'vite'
import { zeroPlugin } from '../vite-plugin'
import type { ZeroConfig } from '../types'

const DIST = {
  'index.html': 'home page',
  '404.html': 'not found page',
  'posts/index.html': 'posts page',
  'posts/1/index.html': 'post 1 page',
  'caf\u00e9/index.html': 'café page',
  'flat.html': 'flat page',
  'de/index.html': 'german home page',
  'de/404.html': 'german not found page',
  'assets/app.js': 'app()',
  '.env/index.html': 'secret',
  '_redirects.json': JSON.stringify({
    redirects: [
      { source: '/members', destination: '/about', permanent: false, statusCode: 307 },
      { source: '/posts', destination: '/never', permanent: false, statusCode: 307 },
    ],
  }),
}

const redirecting = (redirects: { source: string; destination: string; statusCode: number }[]): Record<string, string> => ({
  'index.html': 'home page',
  '_redirects.json': JSON.stringify({ redirects }),
})

const open: { server: PreviewServer; root: string }[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  for (const { server, root } of open.splice(0)) {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

async function build(root: string, files: Record<string, string>): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, 'dist', name)), { recursive: true })
    await writeFile(join(root, 'dist', name), text)
  }
}

interface Options {
  base?: string
  headers?: Record<string, string>
  proxy?: Record<string, string>
  appType?: InlineConfig['appType']
  before?: Plugin
  after?: Plugin
}

async function serve(mode: ZeroConfig['mode'], options: Options & { files?: Record<string, string> } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'static-preview-'))
  await build(root, options.files ?? DIST)
  await writeFile(join(root, 'outside.html'), 'outside')
  await symlink(join(root, 'outside.html'), join(root, 'dist/linked.html'))
  await mkdir(join(root, 'outside'))
  await writeFile(join(root, 'outside/index.html'), 'outside')
  await symlink(join(root, 'outside'), join(root, 'dist/linked'))

  return start(root, mode, options)
}

async function start(root: string, mode: ZeroConfig['mode'], options: Options = {}) {
  const server = await preview({
    configFile: false,
    logLevel: 'silent',
    root,
    ...(options.base ? { base: options.base } : {}),
    ...(options.appType ? { appType: options.appType } : {}),
    plugins: [options.before, zeroPlugin({ mode }), options.after],
    preview: { port: 0, host: '127.0.0.1', headers: options.headers, proxy: options.proxy },
  })
  open.push({ server, root })
  const { port } = server.httpServer.address() as AddressInfo

  return async (path: string, init: RequestInit = {}) => {
    const answer = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', ...init })

    return { status: answer.status, text: await answer.text(), headers: answer.headers, port }
  }
}

/** The path exactly as written: fetch() resolves the dots before it asks. */
const asWritten = (port: number, path: string): Promise<{ status: number | undefined; body: string }> =>
  new Promise((done, fail) => {
    request({ host: '127.0.0.1', port, path }, (answer) => {
      let body = ''
      answer.on('data', (part) => (body += part)).on('end', () => done({ status: answer.statusCode, body }))
    }).on('error', fail).end()
  })

describe('the preview of a static build', () => {
  it.each([
    ['/', 200, 'home page'],
    ['/?from=mail', 200, 'home page'],
    ['/posts', 200, 'posts page'],
    ['/posts/', 200, 'posts page'],
    ['/posts?page=2', 200, 'posts page'],
    ['/posts/1', 200, 'post 1 page'],
    ['/posts/index.html', 200, 'posts page'],
    ['/caf%C3%A9', 200, 'café page'],
    ['/flat', 200, 'flat page'],
    ['/flat.html', 200, 'flat page'],
    ['/de', 200, 'german home page'],
    ['/assets/app.js', 200, 'app()'],
    ['/does-not-exist', 404, 'not found page'],
    ['/posts/2', 404, 'not found page'],
    ['/posts/2/', 404, 'not found page'],
    ['/assets/gone.js', 404, 'not found page'],
    ['/de/gibt-es-nicht', 404, 'german not found page'],
    ['/de/a/b', 404, 'german not found page'],
  ])('%s answers %i with the %s', async (path, status, text) => {
    const get = await serve('ssg')
    const answer = await get(path)

    expect([answer.status, answer.text]).toEqual([status, text])
  })

  it.each([
    ['a hidden folder', '/.env'],
    ['an encoded one', '/%2eenv'],
    ['a malformed escape', '/caf%E9'],
    ['a folder that a link leads out of the build to', '/linked'],
    ['the folder above, encoded', '/posts/%2e%2e/%2e%2e/outside'],
    ['the folder above, with a backslash', '/..%5Coutside'],
  ])('%s is not a page', async (_what, path) => {
    const get = await serve('ssg')
    const { port } = await get('/')
    const answer = await asWritten(port, path)

    expect(answer.status).toBe(404)
    expect(answer.body).not.toMatch(/outside|secret/)
  })

  it('a redirect of the build is followed, a page of the same path comes first', async () => {
    const get = await serve('ssg')

    for (const path of ['/members', '/members/', '/members?a=1']) {
      const answer = await get(path)
      expect([answer.status, answer.headers.get('location')]).toEqual([307, '/about'])
    }
    expect((await get('/posts')).text).toBe('posts page')
  })

  it('a redirect to another host goes to the browser, the preview asks that host for nothing', async () => {
    let asked = 0
    const other = createServer((_req, res) => {
      asked++
      res.end('other host')
    })
    await new Promise<void>((ready) => other.listen(0, '127.0.0.1', ready))
    const target = `http://127.0.0.1:${(other.address() as AddressInfo).port}/shop?a=1&b=2`
    try {
      const get = await serve('ssg', { files: redirecting([{ source: '/shop', destination: target, statusCode: 308 }]) })
      const answer = await get('/shop')

      expect([answer.status, answer.headers.get('location'), answer.text]).toEqual([308, target, ''])
      expect(asked).toBe(0)
    } finally {
      await new Promise((closed) => other.close(closed))
    }
  })

  it('two redirects that point at each other are one answer each, the browser ends the circle', async () => {
    const get = await serve('ssg', {
      files: redirecting([
        { source: '/a', destination: '/b', statusCode: 307 },
        { source: '/b', destination: '/a', statusCode: 307 },
        { source: '/self', destination: '/self', statusCode: 307 },
      ]),
    })

    for (const [path, to] of [['/a', '/b'], ['/b', '/a'], ['/self', '/self']] as const) {
      const answer = await get(path)
      expect([answer.status, answer.headers.get('location')]).toEqual([307, to])
    }
    await expect(get('/a', { redirect: 'follow' })).rejects.toThrow('fetch failed')
    expect((await get('/')).text).toBe('home page')
  })

  it.each([
    ['a list', '[]', 'the whole file'],
    ['broken JSON', '{ "redirects": [', 'the whole file'],
    ['null', 'null', 'the whole file'],
    ['an entry without a status', '{ "redirects": [{ "source": "/old", "destination": "/new" }, null] }', '2 of 2 entries'],
    ['a status that is no redirect', '{ "redirects": [{ "source": "/old", "destination": "/new", "statusCode": 200 }] }', '1 of 1 entries'],
  ])('a _redirects.json with %s is skipped, and said once', async (_what, text, skipped) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const get = await serve('ssg', { files: { 'index.html': 'home page', '404.html': 'not found page', '_redirects.json': text } })

    for (const path of ['/old', '/old', '/other']) expect(await get(path)).toMatchObject({ status: 404, text: 'not found page' })
    expect((await get('/')).text).toBe('home page')
    expect(warn.mock.calls.map(([message]) => message)).toEqual([expect.stringMatching(/^\[Pyreon\] .*_redirects\.json/)])
    expect(warn.mock.calls[0]![0]).toContain(`skips ${skipped} in `)
  })

  it('the redirects beside a skipped entry are followed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const get = await serve('ssg', {
      files: { 'index.html': 'home page', '_redirects.json': '{ "redirects": [{}, { "source": "/old", "destination": "/new", "statusCode": 308 }] }' },
    })

    expect((await get('/old')).headers.get('location')).toBe('/new')
  })

  it.each([
    ['/caf\u00e9', '/caf%C3%A9'],
    ['/\u65e5\u672c?q=a b', '/%E6%97%A5%E6%9C%AC?q=a%20b'],
    ['/caf%C3%A9?q=1&r=%20', '/caf%C3%A9?q=1&r=%20'],
  ])('a redirect to %s sends %s', async (destination, location) => {
    const get = await serve('ssg', { files: redirecting([{ source: '/old', destination, statusCode: 307 }]) })
    const answer = await get('/old')

    expect([answer.status, answer.headers.get('location')]).toEqual([307, location])
  })

  it('shows a build that is made while the preview is open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const root = await mkdtemp(join(tmpdir(), 'static-preview-'))
    const get = await start(root, 'ssg')
    expect((await get('/posts')).status).toBe(404)

    await build(root, DIST)
    expect(await get('/posts')).toMatchObject({ status: 200, text: 'posts page' })
    expect((await get('/members')).headers.get('location')).toBe('/about')

    await build(root, redirecting([{ source: '/members', destination: '/team', statusCode: 308 }]))
    const answer = await get('/members')
    expect([answer.status, answer.headers.get('location')]).toEqual([308, '/team'])
  })

  describe('what the app decides itself', () => {
    const answering = (form: 'direct' | 'returned'): Plugin => ({
      name: 'api-of-the-app',
      configurePreviewServer(server) {
        const add = (): void => {
          server.middlewares.use((req, res, next) => (req.url === '/api/time' ? void res.end('from the plugin') : next()))
        }
        if (form === 'returned') return add
        add()
      },
    })

    it.each([
      ['before zero(), direct', { before: answering('direct') }],
      ['before zero(), returned', { before: answering('returned') }],
      ['after zero(), direct', { after: answering('direct') }],
      ['after zero(), returned', { after: answering('returned') }],
    ] as const)('a plugin %s', async (_what, options) => {
      const get = await serve('ssg', options)

      for (const accept of ['application/json', 'text/html', '*/*']) {
        expect(await get('/api/time', { headers: { accept } })).toMatchObject({ status: 200, text: 'from the plugin' })
      }
      expect(await get('/nope')).toMatchObject({ status: 404, text: 'not found page' })
    })

    it('`preview.proxy`', async () => {
      const api = createServer((_req, res) => res.end('from the proxy'))
      await new Promise<void>((ready) => api.listen(0, '127.0.0.1', ready))
      try {
        const get = await serve('ssg', { proxy: { '/api': `http://127.0.0.1:${(api.address() as AddressInfo).port}` } })

        expect((await get('/api/time')).text).toBe('from the proxy')
      } finally {
        await new Promise((closed) => api.close(closed))
      }
    })

    // 'custom' ends in the last handler of Vite's server, which names the path.
    const typeBy = (appType: 'spa' | 'custom'): Plugin => ({ name: 'type-of-the-app', config: () => ({ appType }) })
    it.each([
      ["'spa' in its config", { appType: 'spa' }, 200, /^home page$/],
      ["'spa' by a plugin before zero()", { before: typeBy('spa') }, 200, /^home page$/],
      ["'spa' by a plugin after zero()", { after: typeBy('spa') }, 200, /^home page$/],
      ["'custom' in its config", { appType: 'custom' }, 404, /Cannot GET \/nope/],
      ["'custom' by a plugin after zero()", { after: typeBy('custom') }, 404, /Cannot GET \/nope/],
    ] as const)('an app that sets appType %s gets what Vite does for it', async (_what, options, status, text) => {
      const answer = await (await serve('ssg', options))('/nope')

      expect(answer.status).toBe(status)
      expect(answer.text).toMatch(text)
    })

    it("a plugin that answers in an app with appType 'custom'", async () => {
      const get = await serve('ssg', { after: answering('returned'), appType: 'custom' })

      expect((await get('/api/time')).text).toBe('from the plugin')
    })
  })

  it('works under a base', async () => {
    const get = await serve('ssg', { base: '/app/' })

    expect((await get('/app/')).text).toBe('home page')
    expect((await get('/app/posts')).text).toBe('posts page')
    expect((await get('/app/posts/')).text).toBe('posts page')
    expect(await get('/app/nope')).toMatchObject({ status: 404, text: 'not found page' })
  })

  it('sends the headers of `preview.headers`, and no body for HEAD', async () => {
    const get = await serve('ssg', { headers: { 'x-from-config': 'yes' } })

    for (const path of ['/posts', '/nope', '/members']) expect((await get(path)).headers.get('x-from-config')).toBe('yes')
    expect(await get('/posts', { method: 'HEAD' })).toMatchObject({ status: 200, text: '' })
    expect((await get('/posts')).headers.get('content-type')).toBe('text/html; charset=utf-8')
  })

  it('without a 404 page an unknown path is a bare 404, and POST is no page', async () => {
    const get = await serve('ssg', { files: { 'index.html': 'home page', 'posts/index.html': 'posts page' } })

    expect(await get('/nope')).toMatchObject({ status: 404, text: '' })
    expect((await get('/posts', { method: 'POST' })).status).toBe(404)
  })

  it('without a 404 page, a hidden page is a bare 404 too', async () => {
    const get = await serve('ssg', { files: { 'index.html': 'home page', '.env/index.html': 'secret', '.notes.html': 'secret' } })

    for (const path of ['/.env', '/.env/', '/%2eenv/', '/.notes']) expect(await get(path)).toMatchObject({ status: 404, text: '' })
  })

  it.each(['spa', 'ssr'] as const)("mode '%s' still falls back to index.html", async (mode) => {
    const get = await serve(mode)

    expect(await get('/any/path')).toMatchObject({ status: 200, text: 'home page' })
  })
})
