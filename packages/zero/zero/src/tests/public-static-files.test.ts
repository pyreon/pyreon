/**
 * `public/` files must be served AS FILES by every serverless / edge deploy.
 *
 * Only the files that are there: a path without a file is the app's, which may
 * answer `/robots.txt` with a middleware or an API route. A list written by
 * hand is wrong in both directions. `e2e/edge-runtimes.spec.ts` runs the
 * artifacts in their real runtimes; these specs read the routing they get.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudflareAdapter } from '../adapters/cloudflare'
import { CLOUDFLARE_ADAPTER_OUTPUT, NETLIFY_ADAPTER_OUTPUT, VERCEL_ADAPTER_OUTPUT } from '../adapters/contract'
import { denoAdapter } from '../adapters/deno'
import { STATIC_MIME_TYPES } from '../adapters/mime'
import { netlifyAdapter } from '../adapters/netlify'
import { nodeAdapter } from '../adapters/node'
import { PRERENDERED_PATHS } from '../adapters/stage'
import { listStaticFiles } from '../adapters/static-files'
import { vercelAdapter } from '../adapters/vercel'

let root: string
let client: string
let server: string
let edge: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'zero-public-files-'))
  client = join(root, 'client')
  server = join(root, 'server')
  edge = join(root, 'server-edge')
  for (const d of [client, server, edge, join(client, 'assets'), join(client, 'icons'), join(client, '.vite'), join(client, '.well-known')]) {
    await mkdir(d, { recursive: true })
  }
  await writeFile(join(client, 'index.html'), '<!--pyreon-app-->')
  await writeFile(join(client, 'robots.txt'), 'User-agent: *')
  await writeFile(join(client, 'humans.txt'), 'humans')
  await writeFile(join(client, 'icons', 'a+b.png'), 'png')
  await writeFile(join(client, '.well-known', 'security.txt'), 'sec')
  await writeFile(join(client, '.vite', 'manifest.json'), '{}')
  await writeFile(join(client, 'assets', 'index-abc.js'), '')
  await writeFile(join(client, '_headers'), '')
  await writeFile(join(server, 'entry-server.js'), 'export default () => new Response("node")')
  await writeFile(join(server, 'template.html'), '<!--pyreon-app-->')
  await writeFile(join(edge, 'entry-server.js'), 'export default () => new Response("edge")')
  await writeFile(join(edge, 'template.html'), '<!--pyreon-app-->')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function ssr(outDir: string) {
  return {
    kind: 'ssr' as const,
    serverEntry: join(server, 'entry-server.js'),
    edgeServerEntry: join(edge, 'entry-server.js'),
    clientOutDir: client,
    outDir,
    projectRoot: outDir,
    config: {},
  }
}

/** Which side of the host answers a path: the route list that each adapter wrote for the files in `client`, read as the host reads it. */
const HOSTS = {
  'netlify edge': async () => {
    const outDir = join(root, 'netlify')
    await netlifyAdapter({ edge: true }).build(ssr(outDir))
    const name = NETLIFY_ADAPTER_OUTPUT.edgeFunctionName
    const src = await readFile(join(outDir, NETLIFY_ADAPTER_OUTPUT.edgeFunctionsDir, name, `${name}.js`), 'utf-8')
    const config = JSON.parse(src.slice(src.indexOf('export const config = ') + 'export const config = '.length)) as {
      excludedPattern: string[]
    }

    return (path: string) => (config.excludedPattern.some((re) => new RegExp(re).test(path)) ? 'file' : 'server')
  },
  vercel: async () => {
    const outDir = join(root, 'vercel')
    await vercelAdapter({ runtime: 'edge' }).build(ssr(outDir))
    const config = JSON.parse(
      await readFile(join(outDir, VERCEL_ADAPTER_OUTPUT.outputDir, 'config.json'), 'utf-8'),
    ) as { routes: { src?: string; dest?: string; continue?: boolean }[] }

    // The FIRST route that matches decides, `src` as it is written
    // (a `continue` route, the security headers, adds to the answer and lets the next one match).
    return (path: string) => {
      for (const r of config.routes) {
        const m = r.src === undefined || r.continue === true ? null : new RegExp(r.src).exec(path)
        const dest = m && r.dest?.replace(/\$(\d+)/g, (_, i: string) => m[Number(i)] ?? '')
        if (m) return dest === path ? 'file' : dest === `/${VERCEL_ADAPTER_OUTPUT.functionName}` ? 'server' : dest
      }
      return undefined
    }
  },
  cloudflare: async () => {
    const { exclude } = await cloudflareRoutes()

    // `*` stands for any text, also with slashes.
    const patterns = exclude.map((rule) => new RegExp(`^${rule.split('*').map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`))
    return (path: string) => (patterns.some((re) => re.test(path)) ? 'file' : 'server')
  },
}

async function cloudflareRoutes(pages: string[] = []): Promise<{ include: string[]; exclude: string[]; worker: string; outDir: string }> {
  const outDir = await mkdtemp(join(root, 'cf-'))
  if (pages.length > 0) await writeFile(join(outDir, PRERENDERED_PATHS), JSON.stringify({ paths: pages }))
  await cloudflareAdapter().build(ssr(outDir))

  return {
    outDir,
    ...(JSON.parse(await readFile(join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.routesFile), 'utf-8')) as { include: string[]; exclude: string[] }),
    worker: await readFile(join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.workerFile), 'utf-8'),
  }
}

/** What the worker answers when a request for `path` reaches it. `node` is the server bundle of these tests. */
async function askWorker(outDir: string, path: string, method = 'GET'): Promise<string> {
  const { default: worker } = (await import(join(outDir, CLOUDFLARE_ADAPTER_OUTPUT.workerFile))) as {
    default: { fetch: (request: Request, env: object) => Promise<Response> }
  }

  return (await worker.fetch(new Request(`https://example.com${path}`, { method }), { ASSETS: { fetch: async () => new Response('the file') } })).text()
}

const PUBLIC = ['/.well-known/security.txt', '/humans.txt', '/icons/a+b.png', '/robots.txt']

describe('listStaticFiles', () => {
  it('lists public files — not HTML, hashed assets, build metadata, platform config or named dirs', async () => {
    expect(await listStaticFiles(client, { assetsDir: 'assets' })).toEqual(PUBLIC)
    expect(await listStaticFiles(client, { assetsDir: 'assets', skip: ['icons'] })).toEqual([
      '/.well-known/security.txt',
      '/humans.txt',
      '/robots.txt',
    ])
  })

  it('honours a custom (nested) assetsDir', async () => {
    await mkdir(join(client, 'static', 'js'), { recursive: true })
    await writeFile(join(client, 'static', 'js', 'x.js'), '')
    expect(await listStaticFiles(client, { assetsDir: 'static/js' })).toContain('/assets/index-abc.js')
    expect(await listStaticFiles(client, { assetsDir: 'static/js' })).not.toContain('/static/js/x.js')
  })
})

describe('adapters route public files to the static layer', () => {
  describe.each(Object.entries(HOSTS))('%s', (_host, build) => {
    it('serves every public file from the static layer, and nothing that only looks like one', async () => {
      const answers = await build()
      for (const path of PUBLIC) expect(answers(path), path).toBe('file')
      for (const path of ['/', '/humans', '/humans.txt/x', '/x/humans.txt', '/robotsXtxt']) expect(answers(path), path).toBe('server')
    })

    it('leaves a name to the app when there is no such file, also one that crawlers and browsers ask for', async () => {
      const names = ['/favicon.ico', '/favicon.svg', '/feed.json', '/manifest.webmanifest', '/robots.txt', '/rss.xml', '/site.webmanifest', '/sitemap.xml']
      await rm(join(client, 'robots.txt'))
      const without = await build()
      expect(names.map((path) => [path, without(path)])).toEqual(names.map((path) => [path, 'server']))

      for (const path of names) await writeFile(join(client, path), '')
      const present = await build()
      expect(names.map((path) => [path, present(path)])).toEqual(names.map((path) => [path, 'file']))
    })
  })

  it('cloudflare: the worker serves any public file it does receive from ASSETS', async () => {
    const { exclude, worker } = await cloudflareRoutes()
    // The staged server bundle and platform files are NOT public.
    expect(exclude.some((p) => p.includes('entry-server') || p.startsWith('/_'))).toBe(false)
    expect(worker).toContain(`const STATIC_FILES = new Set(${JSON.stringify(PUBLIC)})`)
    expect(worker).toContain('return secured(await env.ASSETS.fetch(request), new URL(request.url))')
  })

  it.each(Object.entries(HOSTS))('%s: a name with a space, special letters or a percent sign is the file, as a request has it', async (_, build) => {
    const names = ['/größe.txt', '/two words.txt', '/100%.txt']
    for (const name of [...names, '/a%20b.txt']) await writeFile(join(client, name), '')
    const answers = await build()
    expect(names.map((name) => answers(new URL(`https://example.com${name.replace('%', '%25')}`).pathname))).toEqual(['file', 'file', 'file'])
    expect(answers('/gr%C3%B6%C3%9Fer.txt')).toBe('server')
    // The name of that file has a percent sign, not a space.
    expect([answers('/a%2520b.txt'), answers('/a%20b.txt')]).toEqual(['file', 'server'])
  })

  it('cloudflare: the worker sends the prerendered pages that have no rule', async () => {
    const pages = ['/', ...Array.from({ length: 150 }, (_, i) => `/posts/${i}`), '/über uns']
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { exclude, outDir } = await cloudflareRoutes(pages).finally(() => warn.mockRestore())
    expect(exclude).toContain('/posts/0')
    expect(exclude).not.toContain('/posts/149')
    for (const path of ['/', '/posts/149', '/posts/149/', '/posts/149?page=2', '/über uns', '/%c3%bcber%20uns/']) expect(await askWorker(outDir, path), path).toBe('the file')
    for (const path of ['/posts', '/posts/150', '/posts/149/edit']) expect(await askWorker(outDir, path), path).toBe('node')
    expect(await askWorker(outDir, '/posts/149', 'POST')).toBe('node')
  })

  it('cloudflare: stays within the 100-rule _routes.json limit, says so, and leaves the overflow to the worker', async () => {
    for (let i = 0; i < 150; i++) await writeFile(join(client, `f${String(i).padStart(3, '0')}.txt`), '')
    await writeFile(join(client, 'sitemap.xml'), '')
    const said: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((text: string) => void said.push(text))
    const { include, exclude, outDir } = await cloudflareRoutes().finally(() => warn.mockRestore())
    expect(include.length + exclude.length).toBe(100)
    // The files that are asked for most are no part of the overflow.
    expect(exclude).toEqual(expect.arrayContaining(['/assets/*', '/robots.txt', '/sitemap.xml', '/f000.txt']))
    // 150 files, the sitemap and the four of `PUBLIC`, for 98 rules.
    expect(said).toEqual([expect.stringContaining('100 rules in _routes.json. 57 of the 155 ')])

    // Past the limit the worker is asked, and it has the file.
    expect(exclude).not.toContain('/f149.txt')
    expect(await askWorker(outDir, '/f149.txt')).toBe('the file')
    expect(await askWorker(outDir, '/posts/149')).toBe('node')
  })
})

describe('standalone runners serve public text files with a real content type', () => {
  it('the shared table covers the common public/ types', () => {
    for (const ext of ['.txt', '.xml', '.webmanifest', '.webp', '.avif', '.gif', '.map']) {
      expect(STATIC_MIME_TYPES[ext], ext).toBeDefined()
    }
  })

  it('deno + node runners embed the shared table', async () => {
    const denoOut = join(root, 'deno')
    await denoAdapter().build(ssr(denoOut))
    const nodeOut = join(root, 'node')
    await nodeAdapter().build({ ...ssr(nodeOut), edgeServerEntry: undefined })
    for (const runner of [join(denoOut, 'main.js'), join(nodeOut, 'index.js')]) {
      expect(await readFile(runner, 'utf-8'), runner).toContain(`const MIME_TYPES = ${JSON.stringify(STATIC_MIME_TYPES)}`)
    }
  })
})
