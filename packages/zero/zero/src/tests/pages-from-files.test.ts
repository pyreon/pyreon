// @vitest-environment node
/**
 * A prerendered page (`renderMode: 'ssg'`) is a file on every host, and any
 * other page is for the server: `adapters/page-files.ts`. Asked of what each
 * adapter really writes: the routes of Vercel, the edge functions of Netlify,
 * and the servers for Node, Bun and Deno over sockets.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { bunAdapter } from '../adapters/bun'
import { denoAdapter } from '../adapters/deno'
import { netlifyAdapter } from '../adapters/netlify'
import { nodeAdapter } from '../adapters/node'
import { filesOfPage, listedPages, pageFileRuntime, type SsgFormat } from '../adapters/page-files'
import { requestedPath } from '../adapters/static-files'
import { vercelAdapter } from '../adapters/vercel'
import type { DeployTargets } from '../adapters/deploy-targets'
import type { Adapter, ZeroConfig } from '../types'
import { type Host, netlifyHost, vercelHost } from './host-answers'
import { send, startDenoRunner, startRunner, which } from './runner-harness'

const root = await mkdtemp(join(tmpdir(), 'zero-pages-from-files-'))
afterAll(() => rm(root, { recursive: true, force: true }))

// `/notes/` as `ssg.paths` may say it, and the page `a%2Fb.tsx`, not `a/b.tsx`.
const PAGES = ['/', '/posts/1', '/two words', '/feed.html', '/notes/', '/a%2Fb']
let count = 0

/** Builds an app with `pages` prerendered. The server names itself in its answers, and each file the path it has. Without files: the pages are in the list only. */
async function build(adapter: Adapter, config: ZeroConfig = {}, pages: readonly string[] = PAGES, deploy?: Partial<DeployTargets>, withFiles = true): Promise<string> {
  const dir = join(root, `app-${count++}`)
  const outDir = join(dir, 'dist')
  const server = join(dir, 'server')
  const files: Record<string, string> = {
    [join(server, 'entry-server.js')]: "export default async (request) => new Response('server ' + request.method + ' ' + new URL(request.url).pathname)",
    [join(server, 'template.html')]: '<!--pyreon-app-->',
    [join(outDir, 'index.html')]: '<!--pyreon-app-->',
    [join(outDir, 'assets', 'app.js')]: 'asset',
  }
  for (const page of withFiles ? pages : []) for (const file of filesOfPage(page, config.ssg?.format)) files[join(outDir, file)] = `file ${file}`
  if (pages.length > 0) files[join(outDir, '_pyreon-ssg-paths.json')] = JSON.stringify({ paths: listedPages(pages) })
  for (const [file, text] of Object.entries(files)) {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  await adapter.build({
    kind: 'ssr',
    serverEntry: join(server, 'entry-server.js'),
    edgeServerEntry: join(server, 'entry-server.js'),
    clientOutDir: outDir,
    outDir,
    projectRoot: dir,
    config,
    deploy: { edgeRoutes: [], nodeRoutes: [], schedules: [], ...deploy },
  })

  return outDir
}

type Ask = (path: string, method?: string) => Promise<string>

/** `file <path>` or `server`, whichever server it is. */
const told = (host: Host): Ask => async (path, method) => {
  const answer = host(path, method)
  if (answer === 'nothing') return answer

  return 'file' in answer ? `file ${answer.file}` : 'server'
}

const node = which('node')
const bun = which('bun')

const HOSTS: { name: string; adapter: () => Adapter; missing?: boolean; start: (outDir: string) => Promise<{ ask: Ask; stop?: () => Promise<void> }> }[] = [
  { name: 'vercel', adapter: vercelAdapter, start: async (outDir) => ({ ask: told(vercelHost(dirname(outDir))) }) },
  { name: 'vercel, edge', adapter: () => vercelAdapter({ runtime: 'edge' }), start: async (outDir) => ({ ask: told(vercelHost(dirname(outDir))) }) },
  { name: 'netlify, edge', adapter: () => netlifyAdapter({ edge: true }), start: async (outDir) => ({ ask: told(netlifyHost(outDir)) }) },
  { name: 'node', adapter: nodeAdapter, missing: node === null, start: async (outDir) => running(await startRunner(node!, [join(outDir, 'index.js')])) },
  { name: 'bun', adapter: bunAdapter, missing: bun === null, start: async (outDir) => running(await startRunner(bun!, ['--no-install', join(outDir, 'index.ts')])) },
  { name: 'deno (host over node)', adapter: denoAdapter, missing: node === null, start: async (outDir) => running(await startDenoRunner(node!, outDir)) },
]

function running({ port, stop }: Awaited<ReturnType<typeof startRunner>>): { ask: Ask; stop: () => Promise<void> } {
  return {
    stop,
    ask: async (path, method = 'GET') => {
      const { status, headers, body } = await send(port, `${method} ${path}`)
      expect(status).toBe('200 OK')
      if (body.startsWith('server')) return 'server'
      expect(headers.get('content-type')).toContain('text/html')
      expect(headers.get('cache-control')).toBe('public, max-age=0, must-revalidate')

      return body
    },
  }
}

describe.each(HOSTS.filter(({ missing }) => !missing))('$name', { timeout: 60_000 }, ({ adapter, start }) => {
  describe.each(['directory', 'file', 'both'] as const)("ssg.format: '%s'", (format) => {
    let ask: Ask
    let stop: (() => Promise<void>) | undefined
    beforeAll(async () => {
      ;({ ask, stop } = await start(await build(adapter(), { ssg: { format } })))
    }, 60_000)
    afterAll(() => stop?.())

    it('sends the file of a prerendered page', async () => {
      const [post, words] = [filesOfPage('/posts/1', format)[0], filesOfPage('/two words', format)[0]]
      expect(await ask('/')).toBe('file /index.html')
      expect(await ask('/posts/1')).toBe(`file ${post}`)
      expect(await ask('/posts/1/')).toBe(`file ${post}`)
      expect(await ask('/two%20words')).toBe(`file ${words}`)
      expect(await ask('/feed.html')).toBe('file /feed.html')
      for (const path of ['/notes', '/notes/']) expect(await ask(path), path).toBe(`file ${filesOfPage('/notes', format)[0]}`)
    })

    it('leaves any other page, and what is posted to one of these, to the server', async () => {
      for (const path of ['/posts/2', '/posts', '/posts/1/edit', '/x/posts/1', '/posts/11', '/Posts/1']) expect(await ask(path), path).toBe('server')
      for (const path of ['/', '/posts/1', '/posts/1/', '/two%20words']) expect(await ask(path, 'POST'), path).toBe('server')
    })

    it('leaves an address with an encoded slash or an empty part to the server, which finds another page there or none', async () => {
      for (const path of ['/posts%2F1', '/posts%2f1', '/posts%2F1/', '/a%2Fb', '//', '//posts/1', '/posts//1', '/posts/1//']) expect(await ask(path), path).toBe('server')
      expect(await ask('/a%252Fb')).toBe(`file ${filesOfPage('/a%2Fb', format)[0]}`)
    })
  })

  it('leaves every page to the server when none is prerendered', async () => {
    const { ask, stop } = await start(await build(adapter(), {}, []))
    try {
      for (const path of ['/', '/posts/1']) expect(await ask(path), path).toBe('server')
    } finally {
      await stop?.()
    }
  })
})

describe('the file of a page', () => {
  it.each(['directory', 'file', 'both', undefined] satisfies (SsgFormat | undefined)[])('is the same in a server that a build writes (%s)', (format) => {
    const fileOf = new Function(`${pageFileRuntime(format)}; return __pyreonPageFile`)() as (pages: Set<string>, path: string, pathname: string) => string | null
    const pages = new Set(listedPages(PAGES))
    const ask = (pathname: string): string | null => fileOf(pages, decodeURIComponent(pathname), pathname)
    for (const page of PAGES) expect(ask(requestedPath(page)), page).toBe(filesOfPage(page, format)[0])
    expect(ask('/posts/1/')).toBe(filesOfPage('/posts/1', format)[0])
    for (const path of ['/posts/2', '/posts%2F1', '//']) expect(ask(path), path).toBeNull()
  })

  it('is the same with a slash at the end, and the list has the page once', () => {
    for (const format of ['directory', 'file', 'both'] as const) {
      for (const [path, page] of [['/about/', '/about'], ['/a/b//', '/a/b'], ['//', '/'], ['/feed.html/', '/feed.html']] as const) expect(filesOfPage(path, format), path).toEqual(filesOfPage(page, format))
    }
    expect(listedPages(['/', '/about/', '/about', '/a/b/', '/a//b'])).toEqual(['/', '/about', '/a/b'])
  })
})

describe('vercel', () => {
  it('has the pages below the base of the app', async () => {
    const host = vercelHost(dirname(await build(vercelAdapter(), { base: '/app/' })))
    for (const path of ['/app', '/app/']) expect(host(path)).toMatchObject({ file: '/index.html' })
    expect(host('/app/posts/1')).toMatchObject({ file: '/posts/1/index.html' })
    for (const path of ['/', '/posts/1', '/app/posts/2']) expect(host(path), path).toMatchObject({ server: 'ssr' })
  })

  it('sends them with the security headers, those of their own path', async () => {
    const config = { routeRules: { '/posts/**': { frame: 'same-origin' as const } } }
    const host = vercelHost(dirname(await build(vercelAdapter(), config)))
    for (const [path, frame] of [['/', 'DENY'], ['/two%20words', 'DENY'], ['/posts/1', 'SAMEORIGIN'], ['/posts/1/', 'SAMEORIGIN']] as const) {
      expect(host(path), path).toMatchObject({ headers: { 'X-Frame-Options': frame, 'X-Content-Type-Options': 'nosniff' } })
    }
    // The function sets its own.
    expect(host('/posts/1', 'POST')).toEqual({ server: 'ssr', headers: {} })
    expect(host('/posts/2')).toEqual({ server: 'ssr', headers: {} })
  })

  it('takes them before a route with a runtime of its own', async () => {
    const deploy = { edgeRoutes: [{ pattern: '/posts/:id', file: 'posts/[id].tsx' }] }
    const host = vercelHost(dirname(await build(vercelAdapter(), {}, PAGES, deploy)))
    expect(host('/posts/1')).toMatchObject({ file: '/posts/1/index.html' })
    expect(host('/posts/2')).toMatchObject({ server: 'ssr-edge' })
    expect(host('/posts/1', 'POST')).toMatchObject({ server: 'ssr-edge' })
  })

  it('names thousands of pages in patterns of the length that Vercel takes', async () => {
    const pages = Array.from({ length: 3000 }, (_, i) => `/posts/a-title-of-some-length-${i}`)
    const outDir = await build(vercelAdapter(), {}, pages)
    const host = vercelHost(dirname(outDir))
    expect(pages.filter((page) => !JSON.stringify(host(page)).includes(`${page}/index.html`))).toEqual([])
    expect(Math.max(...host.patterns.map(({ length }) => length))).toBeLessThanOrEqual(4096)
  }, 60_000)

  it('names each file and each page by its whole path', async () => {
    const outDir = await build(vercelAdapter(), { base: '/app/' }, ['/', '/posts/1'])
    const { patterns } = vercelHost(dirname(outDir))
    const named = patterns.filter((pattern) => pattern !== '/(.*)' && !pattern.startsWith('/app/assets/'))
    expect(named.length).toBeGreaterThan(2)
    expect(named.filter((pattern) => !pattern.startsWith('^') || !pattern.endsWith('$'))).toEqual([])
  })

  it('says when a build has more routes than Vercel takes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // A route has room for one address of this length. Twice: a page has a route for its headers, too.
      const pages = (count: number): string[] => Array.from({ length: count }, (_, i) => `/${`${'x'.repeat(200)}/`.repeat(15)}${i}`)
      await build(vercelAdapter(), {}, pages(1000), {}, false)
      expect(warn).not.toHaveBeenCalled()
      await build(vercelAdapter(), {}, pages(1030), {}, false)
      expect(warn.mock.calls.flat()).toEqual([expect.stringMatching(/^\[Pyreon\] vercelAdapter: this build has 20\d\d routes, and Vercel takes 2048 .*1030 prerendered pages/)])
    } finally {
      warn.mockRestore()
    }
  }, 60_000)
})

describe('netlify, edge', () => {
  it('has a function for what is posted to a page only when one of its pages is prerendered', async () => {
    const deploy = { edgeRoutes: [{ pattern: '/posts/:id', file: 'posts/[id].tsx' }] }
    const host = netlifyHost(await build(netlifyAdapter(), {}, PAGES, deploy))
    expect(host('/posts/1')).toEqual({ file: '/posts/1/index.html' })
    expect(host('/posts/2')).toEqual({ server: 'ssr-edge' })
    expect(host('/posts/1', 'POST')).toEqual({ server: 'ssr-edge-post' })
    expect(netlifyHost(await build(netlifyAdapter(), {}, ['/'], deploy)).functions).toEqual(['ssr-edge'])
  })

  it('leaves the pages of a Node route to the Node function', async () => {
    const deploy = { nodeRoutes: [{ pattern: '/posts/:id', file: 'posts/[id].tsx' }] }
    const outDir = await build(netlifyAdapter({ edge: true }), {}, ['/posts/1'], deploy)
    expect(netlifyHost(outDir).functions).toEqual(['ssr-edge'])
    expect(netlifyHost(outDir)('/posts/2')).toEqual({ server: 'ssr' })
  })

  it('names no page of an app below a base, whose files are not at the address of the page', async () => {
    const host = netlifyHost(await build(netlifyAdapter({ edge: true }), { base: '/app/' }))
    expect(host('/app/posts/1')).toEqual({ server: 'ssr-edge' })
    expect(host('/posts/1')).toEqual({ server: 'ssr-edge' })
  })
})
