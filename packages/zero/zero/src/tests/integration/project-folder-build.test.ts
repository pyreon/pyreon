/**
 * The files of the app are below Vite's `root`, wherever the build was started:
 * `vite build apps/web` in the root of a monorepo writes what `vite build`
 * writes in `apps/web`. One app with everything that zero looks for by
 * convention, and a real build from both folders.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ZeroUserConfig, zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

const PAGE = (text: string) => `export default function Page() { return '${text}' }\n`

const STATIC_APP = {
  'index.html':
    '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>',
  'src/entry-client.ts': `import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\nstartClient({ routes })\n`,
  'src/routes/index.ts': PAGE('the start page'),
  'src/routes/about.ts': PAGE('about us'),
}

const APP = {
  ...STATIC_APP,
  // A loader without `getStaticPaths`: `mode: 'auto'` renders this page on the server.
  'src/routes/live.ts': `${PAGE('live')}export const loader = () => 1\n`,
  'src/routes/api/hello.ts': `export const GET = () => new Response('hello from the server')\n`,
  'src/favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4"/></svg>',
}

const made: string[] = []

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(import.meta.dirname, '.tmp-project-folder-'))
  made.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }

  return root
}

/** Every file of a build with its content. */
function filesOf(dist: string): Record<string, string> {
  const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())

  return Object.fromEntries(
    files.map(({ name, parentPath }) => {
      const file = join(parentPath, name)

      return [relative(dist, file), readFileSync(file, 'latin1')]
    }).sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
  )
}

/** Rolldown names a chunk by its content and by the folder the command was started in. */
const withoutHashes = (text: string): string => text.replaceAll(/(\/[\w.-]+?)-[\w-]{8}\.(js|css|svg)\b/g, '$1.$2')

/** Build `root` with the command started in `startedIn`. */
async function buildFrom(startedIn: string, root: string, outDir: string, zero: ZeroUserConfig): Promise<Record<string, string>> {
  // A vitest worker cannot `process.chdir`. Zero and Vite read the folder with `process.cwd()`.
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(startedIn)
  try {
    await build({
      cacheDir: testCacheDir(),
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [pyreon(), zeroPlugin({ buildSummary: false, ...zero })],
      resolve: { conditions: ['bun'] },
      build: { outDir, emptyOutDir: true },
    })
  } finally {
    cwd.mockRestore()
  }

  return filesOf(resolve(startedIn, root, outDir))
}

/** What the built server answers, in a process of its own. */
function answers(dist: string, paths: string[]): { status: number; body: string }[] {
  const entry = pathToFileURL(join(dist, 'server', 'entry-server.js')).href
  const script = `const { default: server } = await import(${JSON.stringify(entry)})
const out = []
for (const path of ${JSON.stringify(paths)}) {
  const res = await server(new Request('http://localhost' + path))
  out.push({ status: res.status, body: await res.text() })
}
process.stdout.write(JSON.stringify(out))`
  const run = spawnSync('node', ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production' } })
  if (run.status !== 0) throw new Error(run.stderr)

  return JSON.parse(run.stdout)
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

describe("an app with mode: 'auto', built from its own folder and from the folder above", () => {
  const zero: ZeroUserConfig = { mode: 'auto', seo: { sitemap: { origin: 'https://example.com' } } }
  let root: string
  let inside: Record<string, string>
  let outside: Record<string, string>

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    root = project(APP)
    inside = await buildFrom(root, root, 'dist', zero)
    outside = await buildFrom(dirname(root), relative(dirname(root), root), 'dist', zero)
  }, 240_000)

  it('writes the same files', () => {
    const names = (files: Record<string, string>) => Object.keys(files).map(withoutHashes)
    expect(names(outside)).toEqual(names(inside))
    // Not the code, where Rolldown writes the path from the folder of the command into comments,
    // and not the list of the pages, which has them in the order they were finished.
    const pages = (files: Record<string, string>) =>
      Object.entries(files).filter(([file]) => !/\.js(?:\.br|\.gz)?$|_pyreon-ssg-paths\.json$/.test(file)).map((entry) => entry.map(withoutHashes))
    expect(pages(outside)).toEqual(pages(inside))
  })

  it('has the static pages, the sitemap, the favicon and a server', () => {
    expect(outside['client/index.html']).toContain('the start page')
    expect(outside['client/about/index.html']).toContain('about us')
    expect(outside).not.toHaveProperty(['client/live/index.html'])
    expect(outside['client/sitemap.xml']).toContain('<loc>https://example.com/about</loc>')
    expect(outside['client/favicon.svg']).toContain('<circle')
    expect(outside['client/index.html']).toContain('rel="icon"')
  })

  it('answers the server page and the API route', () => {
    const [page, api] = answers(join(root, 'dist'), ['/live', '/api/hello'])
    expect(page).toMatchObject({ status: 200, body: expect.stringContaining('live') })
    expect(api).toEqual({ status: 200, body: 'hello from the server' })
  })
})

it("mode: 'auto' gives static pages with an API route a server, and static pages alone none", async () => {
  const { 'src/routes/api/hello.ts': hello } = APP
  const root = project({ ...STATIC_APP, 'src/routes/api/hello.ts': hello })
  const served = await buildFrom(dirname(root), root, 'dist', { mode: 'auto' })
  expect(served['client/about/index.html']).toContain('about us')
  expect(answers(join(root, 'dist'), ['/api/hello'])).toEqual([{ status: 200, body: 'hello from the server' }])

  const alone = await buildFrom(dirname(root), project(STATIC_APP), 'dist', { mode: 'auto' })
  expect(alone['about/index.html']).toContain('about us')
  expect(Object.keys(alone).filter((file) => file.includes('entry-server'))).toEqual([])
}, 240_000)
