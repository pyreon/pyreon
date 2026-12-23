// @vitest-environment node
/**
 * What a static build records for a `redirect()`, with and without a base: a real build of a small app, then its preview.
 * The router puts the base in front of the target in the browser, so the build has to do the same.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, preview } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { zeroPlugin } from '../vite-plugin'
import { withBase } from '../with-base'
import { testCacheDir } from './vite-test-cache'

const PACKAGE = resolve(import.meta.dirname, '../..')
const page = (code: string): string => `import { redirect } from '@pyreon/router'\n${code}\nexport default () => <p>page</p>\n`

/** Path → where its redirect leads, as the app writes it, and what is recorded under `/app/`. */
const REDIRECTS = {
  '/by-loader': ['/login', '/app/login'],
  '/by-guard': ['/login', '/app/login'],
  '/with-query': ['/login?next=/by-loader#form', '/app/login?next=/by-loader#form'],
  '/to-home': ['/', '/app/'],
  '/has-base': ['/app/login', '/app/login'],
  '/other-origin': ['https://other.test/x', 'https://other.test/x'],
} as const

const paths = Object.keys(REDIRECTS) as (keyof typeof REDIRECTS)[]

const FILES = {
  'index.html': '<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/entry-client.ts"></script></body></html>',
  'src/entry-client.ts': "import { startClient } from '@pyreon/zero/client'\nimport { routes } from 'virtual:zero/routes'\nstartClient({ routes })\n",
  'src/routes/index.tsx': 'export default () => <p>home page</p>\n',
  'src/routes/login.tsx': 'export default () => <p>login page</p>\n',
  ...Object.fromEntries(
    paths.map((path) => {
      const to = JSON.stringify(REDIRECTS[path][0])
      const code = path === '/by-guard' ? `export const guard = () => ${to}` : `export const loader = () => redirect(${to})`

      return [`src/routes${path}.tsx`, page(code)]
    }),
  ),
}

let root: string

beforeAll(() => {
  // Inside the package, so that the app finds the packages of the repo.
  root = mkdtempSync(join(PACKAGE, '.redirect-base-'))
  for (const [name, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

async function built(base: string | undefined): Promise<{ dist: string; get: (path: string) => Promise<Response>; close: () => Promise<void> }> {
  const outDir = `dist-${base === undefined ? 'root' : 'base'}`
  const config = {
    configFile: false,
    root,
    logLevel: 'silent',
    cacheDir: testCacheDir(),
    resolve: { conditions: ['bun'] },
    build: { outDir },
    plugins: [pyreon(), zeroPlugin({ mode: 'ssg', ...(base === undefined ? {} : { base }), ssg: { paths: ['/', '/login', ...paths], redirectsAsHtml: 'meta-refresh' } })],
  } as const
  await build(config as never)
  // Without the pages of `redirectsAsHtml`, the preview answers with the recorded redirects.
  const dist = join(root, outDir)
  const html = Object.fromEntries(paths.map((path) => [path, readFileSync(join(dist, path, 'index.html'), 'utf8')]))
  for (const path of paths) rmSync(join(dist, path), { recursive: true })
  writeFileSync(join(dist, 'refresh.json'), JSON.stringify(html))
  const server = await preview({ ...config, preview: { port: 0, host: '127.0.0.1' } } as never)
  const { port } = server.httpServer.address() as AddressInfo

  return {
    dist,
    get: (path) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' }),
    close: () => server.close(),
  }
}

describe('the redirects of a static build', () => {
  it.each([
    ['under a base', '/app/', 1],
    ['at the root', undefined, 0],
  ] as const)('%s lead where the router leads in the browser', async (_what, base, column) => {
    const { dist, get, close } = await built(base)
    try {
      const expected = Object.fromEntries(paths.map((path) => [path, REDIRECTS[path][column]]))
      const lines = readFileSync(join(dist, '_redirects'), 'utf8').split('\n').filter((line) => line.startsWith('/'))
      const { redirects } = JSON.parse(readFileSync(join(dist, '_redirects.json'), 'utf8')) as { redirects: { source: string; destination: string }[] }
      const refresh = JSON.parse(readFileSync(join(dist, 'refresh.json'), 'utf8')) as Record<string, string>

      // The source has no base: a host puts the whole folder below it.
      expect(Object.fromEntries(lines.map((line) => line.split(' ').slice(0, 2)))).toEqual(expected)
      expect(Object.fromEntries(redirects.map(({ source, destination }) => [source, destination]))).toEqual(expected)
      for (const path of paths) {
        expect(refresh[path]).toContain(`content="0; url=${expected[path]}"`)
        expect(refresh[path]).toContain(`<link rel="canonical" href="${expected[path]}">`)
      }

      const prefix = base === undefined ? '' : '/app'
      for (const path of paths) expect((await get(prefix + path)).headers.get('location')).toBe(expected[path])
      const login = await get(expected['/by-loader']!)
      expect([login.status, await login.text()]).toEqual([200, expect.stringContaining('login page')])
    } finally {
      await close()
    }
  }, 120_000)
})

describe('withBase', () => {
  it.each([
    ['', '/login', '/login'],
    ['/app', '/login', '/app/login'],
    ['/app', '/', '/app/'],
    ['/app', '/application', '/app/application'],
    ['/app', '/app', '/app'],
    ['/app', '/app/login', '/app/login'],
    ['/app', '/app?a=1', '/app?a=1'],
    ['/app', '/app#a', '/app#a'],
    ['/app', '//other.test/x', '//other.test/x'],
    ['/app', 'https://other.test/x', 'https://other.test/x'],
  ])('base %j, target %s: %s', (base, to, address) => {
    expect(withBase(base, to)).toBe(address)
  })
})
