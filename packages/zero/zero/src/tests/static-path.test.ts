// @vitest-environment node
/**
 * How a request becomes an answer in the standalone runners, over real sockets
 * against the files `nodeAdapter`, `bunAdapter` and `denoAdapter` really emit:
 *
 * 1. A static path is decoded once, resolved once, and must stay a public file
 *    inside the client folder (`adapters/static-path.ts`).
 * 2. Every request gets an answer, and the runner serves the next one.
 */
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import path, { basename, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { bunAdapter } from '../adapters/bun'
import { denoAdapter } from '../adapters/deno'
import { nodeAdapter } from '../adapters/node'
import { STATIC_PATH_RUNTIME, staticBasePrefix } from '../adapters/static-path'
import { type SentAnswer, send, startDenoRunner, startRunner, which } from './runner-harness'

type Runner = Awaited<ReturnType<typeof startRunner>>

const node = which('node')
const bun = which('bun')
const deno = which('deno')

/** The app behind the runner: names itself, so an answer it gave is told from a file. */
const APP = `const state = { cancelled: 0 }
export default async (req) => {
  const url = new URL(req.url)
  const header = url.searchParams.get('header')
  if (header !== null) {
    const body = new ReadableStream({ cancel() { state.cancelled++ } })
    return new Response(body, { status: 302, headers: { 'x-value': decodeURIComponent(header) } })
  }
  if (url.pathname === '/throw') throw new Error('secret detail')
  if (url.pathname === '/no-response') return undefined
  if (url.pathname === '/state') return Response.json(state)
  if (url.pathname === '/read') return new Response('read ' + (await req.text()))
  return new Response('app ' + req.method + ' ' + url.pathname)
}
`

/** Build the runner for `kind` over a small client, then plant the files no request may read. */
async function build(root: string, kind: 'node' | 'bun' | 'deno', base?: string): Promise<string> {
  const client = join(root, 'client-src')
  const server = join(root, 'server-src')
  // A folder name that needs encoding in a file URL.
  const outDir = join(root, `${kind} out`)
  for (const dir of [client, server, outDir, join(client, 'assets'), join(client, '.well-known'), join(client, 'docs')]) {
    await mkdir(dir, { recursive: true })
  }
  await writeFile(join(server, 'entry-server.js'), APP)
  const files: Record<string, string> = {
    'index.html': '<html></html>',
    'assets/app.js': 'file app.js',
    'plain.js': 'file plain.js',
    'with space.txt': 'file with space.txt',
    'žluť.txt': 'file žluť.txt',
    '100%25.txt': 'file 100%25.txt',
    '.well-known/security.txt': 'file security.txt',
    '.well-known/apple-app-site-association': 'file apple-app-site-association',
    CNAME: 'file CNAME',
    'logo.PNG': 'file logo.PNG',
    'page.HTML': 'file page.HTML',
    'sw.js': 'file sw.js',
    'app.webmanifest': 'file app.webmanifest',
    'docs/index.html': 'file docs/index.html',
  }
  for (const [name, text] of Object.entries(files)) await writeFile(join(client, name), text)
  await writeFile(join(outDir, '_pyreon-ssg-paths.json'), '{"paths":["/docs"]}')
  const options = {
    kind: 'ssr' as const,
    serverEntry: join(server, 'entry-server.js'),
    clientOutDir: client,
    outDir,
    projectRoot: root,
    config: base === undefined ? {} : { base },
  }
  if (kind === 'node') await nodeAdapter({ precompress: true }).build(options)
  else if (kind === 'bun') await bunAdapter({ precompress: true }).build(options)
  else await denoAdapter().build({ ...options, edgeServerEntry: options.serverEntry })

  const staged = join(outDir, 'client')
  await mkdir(join(staged, '.vite'))
  await mkdir(join(outDir, 'client-notes'))
  await writeFile(join(staged, '.vite', 'manifest.json'), 'PRIVATE')
  await writeFile(join(staged, '.settings.txt'), 'PRIVATE')
  await writeFile(join(outDir, 'notes.txt'), 'PRIVATE')
  await writeFile(join(outDir, 'client-notes', 'notes.txt'), 'PRIVATE')
  await symlink('with space.txt', join(staged, 'link-public.txt'))
  await symlink('.settings.txt', join(staged, 'link-hidden.txt'))
  await symlink('../notes.txt', join(staged, 'link-outside.txt'))
  await symlink('../client-notes', join(staged, 'link-folder'))
  await symlink('../notes.txt', join(staged, 'plain.js.br'))

  return outDir
}

const runners: { name: string; kind: 'node' | 'bun' | 'deno'; missing: boolean; start: (outDir: string, base?: string) => Promise<Runner> }[] = [
  { name: 'node', kind: 'node', missing: node === null, start: (out, base) => startRunner(node!, [join(out, 'index.js')], {}, base) },
  { name: 'bun', kind: 'bun', missing: bun === null, start: (out, base) => startRunner(bun!, ['--no-install', join(out, 'index.ts')], {}, base) },
  { name: 'deno (host over node)', kind: 'deno', missing: node === null, start: (out, base) => startDenoRunner(node!, out, {}, base) },
  {
    name: 'deno',
    kind: 'deno',
    missing: deno === null,
    // The documented permissions: the client folder is all the runner reads.
    start: (out, base) => startRunner(deno!, ['run', '--no-prompt', '--allow-net', '--allow-env', `--allow-read=${join(out, 'client')}`, join(out, 'main.js')], {}, base),
  },
]

describe.each(runners)('$name runner', { timeout: 40_000 }, ({ kind, missing, start }) => {
  let root = ''
  let runner: Runner | undefined
  const get = (target: string, headers: string[] = []): Promise<SentAnswer> => send(runner!.port, `GET ${target}`, headers)

  beforeAll(async () => {
    if (missing) return
    root = await mkdtemp(join(tmpdir(), 'zero-static-path-'))
    // Started through a link to the release, as many deployments do.
    const release = join(root, 'release')
    const outDir = await build(release, kind)
    await symlink('release', join(root, 'current'))
    runner = await start(join(root, 'current', basename(outDir)))
  }, 40_000)
  afterAll(async () => {
    await runner?.stop()
    if (root !== '') await rm(root, { recursive: true, force: true })
  })

  it.skipIf(missing)('serves the public file a path names, decoded once', async () => {
    const paths: [target: string, file: string][] = [
      ['/assets/app.js', 'app.js'],
      ['/assets%2Fapp.js', 'app.js'],
      ['/with%20space.txt', 'with space.txt'],
      ['/%C5%BElu%C5%A5.txt', 'žluť.txt'],
      // The file is named `100%25.txt`: what its once-decoded path says.
      ['/100%2525.txt', '100%25.txt'],
      ['/.well-known/security.txt', 'security.txt'],
      ['/link-public.txt', 'with space.txt'],
    ]
    for (const [target, file] of paths) {
      const answer = await get(target)
      expect([target, answer.status, answer.body]).toEqual([target, '200 OK', `file ${file}`])
    }
    expect((await get('/100%25.txt')).body).toBe('app GET /100%25.txt')
    expect((await get('/assets/app.js')).headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    // `denoAdapter` renders prerendered routes through the handler.
    if (kind !== 'deno') expect((await get('/docs')).body).toBe('file docs/index.html')
  })

  it.skipIf(missing)('answers every other spelling of a path from the app, never with a file', async () => {
    const encode = (s: string, chars: RegExp): string =>
      s.replace(chars, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
    const serverFile = kind === 'deno' ? '../server-edge/entry-server.js' : '../server/entry-server.js'
    const names = ['.settings.txt', '.vite/manifest.json', '../notes.txt', '../client-notes/notes.txt', serverFile]
    const targets = new Set<string>()
    for (const name of names) {
      for (const from of [name, `assets/../${name}`, `/${name}`]) {
        for (const spelled of [from, from.replaceAll('/', '\\'), `${from}\0.js`]) {
          // What is encoded besides a NUL and a backslash: nothing, every dot, a
          // segment's leading dots (the extension stays), slashes, slashes and dots.
          for (const chars of [/[\0\\]/g, /[\0\\.]/g, /[\0\\]|(?<=(?:^|[/\\])\.*)\./g, /[\0\\/]/g, /[\0\\./]/g]) {
            let target = encode(spelled, chars)
            for (let depth = 0; depth < 4; depth++) {
              targets.add(`/${target}`)
              target = encode(target, /%/g)
            }
          }
        }
      }
    }
    expect(targets.size).toBeGreaterThan(300)
    for (const target of targets) {
      const answer = await get(target)
      expect(answer.body, target).toMatch(/^app GET \//)
    }
  })

  it.skipIf(missing)('follows a symlink only to a public file inside the client folder', async () => {
    for (const target of ['/link-hidden.txt', '/link-outside.txt', '/link-folder/notes.txt']) {
      expect((await get(target)).body).toBe(`app GET ${target}`)
    }
    // A precompressed sibling is a file of its own: here it is refused, so the
    // original is sent.
    const plain = await get('/plain.js', ['Accept-Encoding: br'])
    expect([plain.body, plain.headers.get('content-encoding')]).toEqual(['file plain.js', undefined])
  })

  it.skipIf(missing)('serves a file without an extension, and leaves every path that names no file to the app', async () => {
    expect((await get('/CNAME')).body).toBe('file CNAME')
    expect((await get('/.well-known/apple-app-site-association')).body).toBe('file apple-app-site-association')
    // A route, a folder, a path below a file, a slash after a file, names no file
    // system can hold, and escapes that are no text (links from old sites).
    const long = `/${'a'.repeat(9000)}`
    const targets = ['/', '/about', '/assets', '/assets/', '/CNAME/x', '/CNAME/', '/plain.js/', '/plain.js%2F']
    for (const target of [...targets, long, `${long}.js`, '/ab'.repeat(3000), '/%', '/%zz.txt', '/caf%E9', '/caf%E9.html']) {
      const answer = await get(target)
      expect([answer.status, answer.body]).toEqual(['200 OK', `app GET ${target}`])
    }
  })

  it.skipIf(missing)('answers HEAD for a file with the headers of GET and no body', async () => {
    for (const target of ['/assets/app.js', '/CNAME', ...(kind === 'deno' ? [] : ['/docs'])]) {
      const [got, head] = [await get(target), await send(runner!.port, `HEAD ${target}`)]
      // Bun names a file of unknown type in a header of its own (1.4: not for HEAD).
      for (const name of ['date', 'content-disposition']) {
        got.headers.delete(name)
        head.headers.delete(name)
      }
      expect(got.headers.get('content-length')).toBe(String(got.body.length))
      expect([target, head.status, head.body, head.headers]).toEqual([target, '200 OK', '', got.headers])
    }
    expect((await send(runner!.port, 'HEAD /about')).status).toBe('200 OK')
  })

  it.skipIf(missing)('names the type and the lifetime of a file by its name, in any case', async () => {
    const hour = 'public, max-age=3600'
    const revalidate = 'public, max-age=0, must-revalidate'
    const files: [target: string, type: RegExp, cacheControl: string][] = [
      ['/logo.PNG', /^image\/png$/, hour],
      ['/page.HTML', /^text\/html\b/, revalidate],
      ['/sw.js', /^(?:application|text)\/javascript\b/, revalidate],
      ['/app.webmanifest', /^application\/manifest\+json$/, revalidate],
      ['/CNAME', /^application\/octet-stream$/, hour],
    ]
    for (const [target, type, cacheControl] of files) {
      const { headers } = await get(target)
      expect(headers.get('content-type'), target).toMatch(type)
      expect([target, headers.get('cache-control')]).toEqual([target, cacheControl])
    }
  })

  it.skipIf(missing)('answers a method no web Request can carry with 501', async () => {
    expect((await send(runner!.port, 'TRACE /')).status).toBe('501 Not Implemented')
    expect((await send(runner!.port, 'TRACE /assets/app.js')).status).toBe('501 Not Implemented')
    expect((await send(runner!.port, 'OPTIONS /x')).body).toBe('app OPTIONS /x')
  })

  it.skipIf(missing)('answers 500, without the reason, when the app gives no usable response', async () => {
    const failed = await get('/throw')
    expect([failed.status, failed.body]).toEqual(['500 Internal Server Error', 'Internal Server Error'])
    // Bun answers an absent response itself (204).
    if (kind !== 'bun') expect((await get('/no-response')).status).toBe('500 Internal Server Error')
    expect((await get('/next')).body).toBe('app GET /next')
  })

  it.skipIf(missing)('answers 500 for a response header that cannot be sent, and releases its body', async () => {
    const before = JSON.parse((await get('/state')).body) as { cancelled: number }
    // Bun's server writes such a value as it is.
    if (kind !== 'bun') {
      const answer = await get('/?header=a%2501b')
      expect([answer.status, answer.body]).toEqual(['500 Internal Server Error', 'Internal Server Error'])
      expect(answer.headers.get('x-value')).toBeUndefined()
      expect(JSON.parse((await get('/state')).body)).toEqual({ cancelled: before.cancelled + 1 })
    }
    expect((await get('/next')).body).toBe('app GET /next')
  })
})

describe.each(runners)('$name runner, client leaving mid-upload', { timeout: 40_000 }, ({ kind, missing, start }) => {
  it.skipIf(missing)('drops that request, read by the app or not, and serves the next one', async () => {
    const root = await mkdtemp(join(tmpdir(), 'zero-upload-'))
    const runner = await start(await build(root, kind))
    try {
      for (const target of ['/read', '/unread']) {
        await new Promise<void>((resolve, reject) => {
          const socket = connect(runner.port, '127.0.0.1', () => {
            socket.write(`POST ${target} HTTP/1.1\r\nHost: app.example\r\nContent-Length: 1000\r\n\r\nfirst part`)
            setTimeout(() => socket.destroy(), 100)
          })
          socket.on('error', reject)
          socket.on('close', () => resolve())
          socket.resume()
        })
        await new Promise((r) => setTimeout(r, 100))
        const next = await send(runner.port, 'POST /read', ['Content-Length: 5'], 'hello')
        expect([target, next.status, next.body]).toEqual([target, '200 OK', 'read hello'])
      }
    } finally {
      await runner.stop()
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe.each(runners)('$name runner under a base path', ({ kind, missing, start }) => {
  it.skipIf(missing)('looks a file up without the base, and only under it', { timeout: 40_000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'zero-static-base-'))
    const runner = await start(await build(root, kind, '/app/'), '/app')
    try {
      expect((await send(runner.port, 'GET /app/assets/app.js')).body).toBe('file app.js')
      expect((await send(runner.port, 'GET /assets/app.js')).body).toBe('app GET /assets/app.js')
      expect((await send(runner.port, 'GET /application/plain.js')).body).toBe('app GET /application/plain.js')
      expect((await send(runner.port, 'GET /app/.settings.txt')).body).toBe('app GET /app/.settings.txt')
    } finally {
      await runner.stop()
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe.each(runners)('$name runner, client built into the output folder', ({ kind, missing, start }) => {
  it.skipIf(missing)("serves the client's files, and none of the build's and the platforms' records", { timeout: 40_000 }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'zero-static-records-'))
    // As zero builds: client, server bundle and records share one folder, and
    // staging copies everything it does not know.
    const outDir = join(root, 'dist')
    const serverDir = join(outDir, kind === 'deno' ? 'server-edge' : 'server')
    for (const dir of [serverDir, join(outDir, '_assets'), join(outDir, 'docs')]) await mkdir(dir, { recursive: true })
    const serverEntry = join(serverDir, 'entry-server.js')
    await writeFile(serverEntry, APP)
    const records = [
      '_headers',
      '_redirects',
      '_redirects.json',
      '_routes.json',
      '_worker.js',
      '_pyreon-ssg-paths.json',
      '_pyreon-ssg-errors.json',
      '_pyreon-revalidate.json',
    ]
    // Long enough for a precompressed sibling.
    for (const name of records) await writeFile(join(outDir, name), `{"paths":[],"private":"${'x'.repeat(2000)}"}`)
    const files = ['_assets/app.js', '_notes.txt', '_headers.txt', 'docs/_headers', '_pyreon.js']
    for (const name of files) await writeFile(join(outDir, name), `file ${name}`)
    const options = { kind: 'ssr' as const, serverEntry, clientOutDir: outDir, outDir, projectRoot: root, assetsDir: '_assets', config: {} }
    if (kind === 'node') await nodeAdapter({ precompress: true }).build(options)
    else if (kind === 'bun') await bunAdapter({ precompress: true }).build(options)
    else await denoAdapter().build({ ...options, edgeServerEntry: serverEntry })
    await writeFile(join(outDir, 'client', '_redirects.br'), 'PRIVATE')
    const runner = await start(outDir)
    try {
      for (const name of files) expect((await send(runner.port, `GET /${name}`)).body).toBe(`file ${name}`)
      expect(await readdir(join(outDir, 'client'))).toEqual(expect.arrayContaining(records))
      for (const record of records) {
        const siblings = [`/${record}.br`, `/${record}.gz`]
        for (const target of [`/${record}`, `//${record}`, `/${record.toUpperCase()}`, `/%5F${record.slice(1)}`, `/docs/../${record}`, ...siblings]) {
          expect((await send(runner.port, `GET ${target}`)).body, target).toMatch(/^app GET \//)
        }
      }
    } finally {
      await runner.stop()
      await rm(root, { recursive: true, force: true })
    }
  })
})

type RealPath = (path: string) => Promise<string>

interface ClientFiles {
  file: (path: string) => Promise<string | null>
  beside: (file: string, suffix: string) => Promise<string | null>
}

/** The emitted resolver, with the path flavour of another platform. */
function resolver(flavour: typeof path.posix): {
  staticPath: (pathname: string, base: string) => string | null
  clientFiles: (clientDir: string, realPath: RealPath) => Promise<ClientFiles>
} {
  return new Function(
    'join',
    'sep',
    `${STATIC_PATH_RUNTIME}\nreturn { staticPath: __pyreonStaticPath, clientFiles: __pyreonClientFiles }`,
  )(flavour.join, flavour.sep) as ReturnType<typeof resolver>
}

describe('the emitted resolver', () => {
  it.each([
    ['/.vite/manifest.json', null],
    ['/%2evite/manifest.json', null],
    ['/%2Evite/manifest.json', null],
    ['/.env', null],
    ['/a/.git/config', null],
    ['/a%5C.git%5Cconfig', null],
    ['/a/.well-known/x', null],
    ['/a%00.txt', null],
    ['/.well-known/security.txt', '/.well-known/security.txt'],
    ['/assets/index-abc.js', '/assets/index-abc.js'],
    ['/file.with.dots.txt', '/file.with.dots.txt'],
    ['/a%20b%2525.txt', '/a b%25.txt'],
    ['/caf%E9', null],
    ['/_routes.json', null],
    ['/_worker.js/index.js', null],
    ['/_pyreon-ssg-errors.json.br', null],
    ['/_routes.js', '/_routes.js'],
    ['/_next/_headers', '/_next/_headers'],
  ])('%s names %j', (pathname, named) => {
    expect(resolver(path.posix).staticPath(pathname, '')).toBe(named)
  })

  it('compares Windows paths with their own separator', async () => {
    const { clientFiles, staticPath } = resolver(path.win32)
    const moved: Record<string, string> = {
      'C:\\srv\\client\\outside.txt': 'C:\\srv\\client-notes\\notes.txt',
      'C:\\srv\\client\\hidden.txt': 'C:\\srv\\client\\.vite\\manifest.json',
    }
    const files = await clientFiles('C:\\srv\\client', async (p) => moved[p] ?? p)
    expect(await files.file('/assets/app.js')).toBe('C:\\srv\\client\\assets\\app.js')
    expect(await files.file('/outside.txt')).toBeNull()
    expect(await files.file('/hidden.txt')).toBeNull()
    expect(await files.file('/_worker.js\\index.js')).toBeNull()
    expect(staticPath('/assets%5Capp.js', '')).toBeNull()
  })

  it('serves nothing, and says why, when the client folder cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const files = await resolver(path.posix).clientFiles('/srv/client', () => Promise.reject(new Error('denied')))
      expect(await files.file('/assets/app.js')).toBeNull()
      expect(await files.beside('/srv/client/assets/app.js', '.br')).toBeNull()
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/\[Pyreon\] Static files are not served: cannot read \/srv\/client\./), expect.any(Error))
    } finally {
      error.mockRestore()
    }
  })

  it('reads below the given folder when its real location may not be read', async () => {
    // Deno, `--allow-read=/srv/current`, where `current` links to `release-2`.
    const realPath: RealPath = async (p) => {
      if (p !== '/srv/current' && !p.startsWith('/srv/current/')) throw new Error(`denied: ${p}`)
      const links: Record<string, string> = {
        '/srv/current/link.txt': '/srv/release-2/docs/a.txt',
        '/srv/current/outside.txt': '/srv/notes.txt',
        '/srv/current/hidden.txt': '/srv/release-2/.env',
      }

      return links[p] ?? p.replace('/srv/current', '/srv/release-2')
    }
    const files = await resolver(path.posix).clientFiles('/srv/current', realPath)
    expect(await files.file('/assets/app.js')).toBe('/srv/current/assets/app.js')
    expect(await files.beside('/srv/current/assets/app.js', '.br')).toBe('/srv/current/assets/app.js.br')
    expect(await files.file('/link.txt')).toBe('/srv/current/docs/a.txt')
    expect(await files.file('/outside.txt')).toBeNull()
    expect(await files.file('/hidden.txt')).toBeNull()
  })

  it('keeps the release it started with when the link to it moves', async () => {
    let release = '/srv/release-1'
    const files = await resolver(path.posix).clientFiles('/srv/current', async (p) => p.replace('/srv/current', release))
    release = '/srv/release-2'
    expect(await files.file('/assets/app.js')).toBe('/srv/release-1/assets/app.js')
  })

  it('works when the client folder is the filesystem root', async () => {
    const files = await resolver(path.posix).clientFiles('/', async (p) => p)
    expect(await files.file('/app.js')).toBe('/app.js')
  })

  it('normalizes the base to one leading slash and no trailing one', () => {
    expect(['', '/', '//', '/app', '/app/', 'app/', undefined].map(staticBasePrefix)).toEqual(['', '', '', '/app', '/app', '/app', ''])
  })
})

it('has node and bun to run the emitted runners with', () => {
  expect({ node, bun }).toEqual({ node: expect.any(String), bun: expect.any(String) })
})
