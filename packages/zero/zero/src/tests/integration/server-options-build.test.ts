/**
 * Real builds with functions in `zero({ … })`: vite.config.ts is not part of
 * the server, so an app whose server entry lacks such a rule gets no build, or
 * a server that does not start, with the lines to add. The rule itself is
 * covered in `../config-code.test.ts`; this file covers that the build, the
 * BUILT `dist/server/entry-server.js` and `zero dev` ask it.
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger, createServer as createViteServer } from 'vite'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { securityHeaders, varyEncoding } from '../../cache'
import { loggerMiddleware } from '../../logger'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

type Handler = (req: Request) => Promise<Response>

const BUILD_MS = 180_000

const TEMPLATE = readFileSync(resolve(import.meta.dirname, '../../../../create-zero/templates/_shared/src/entry-server.ts'), 'utf-8').replaceAll(
  '{{ssrMode}}',
  'string',
)

const IMPORTS = `import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
`

const deny = () => new Response('denied', { status: 401 })
const byHost = (req: Request) => new URL(req.url).host + new URL(req.url).pathname
const made: string[] = []

let warn: ReturnType<typeof vi.spyOn>
/** What the builds of a test left to the server's start. */
let leftOpen: string[] = []
/** The warnings about functions in vite.config.ts, or those with another text. */
const warnings = (about = 'vite.config') => warn.mock.calls.map((call: unknown[]) => String(call[0])).filter((text: string) => text.includes(about))

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  leftOpen = []
})

afterEach(() => warn.mockRestore())

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A private copy of the fixture with these files in `src/`. */
function makeApp(files: Record<string, string>): string {
  const root = resolve(import.meta.dirname, `.tmp-fixture-server-options-${made.length}`)
  made.push(root)
  cpSync(resolve(import.meta.dirname, 'fixture-isr-locale'), root, { recursive: true })
  for (const [name, source] of Object.entries(files)) writeFileSync(join(root, 'src', name), source)

  return root
}

/** Build the app; `load` starts the built server. */
async function buildApp(config: ZeroConfig, files: Record<string, string> = {}): Promise<{ load: () => Promise<Handler> }> {
  const root = makeApp(files)
  const logger = createLogger('error')
  logger.info = (text) => {
    if (text.includes('The build cannot tell')) leftOpen.push(/whether (.*) of zero/.exec(text)![1]!)
  }
  await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    customLogger: logger,
    plugins: [pyreon(), ...zeroPlugin(config)],
    resolve: { conditions: ['bun'] },
    build: { outDir: 'dist-options', emptyOutDir: true },
  })
  const server = join(root, 'dist-options/server/entry-server.js')
  expect(existsSync(server)).toBe(true)

  return {
    load: async () => {
      // The test process already loaded @pyreon/* from src (for the build);
      // the built bundle carries its own copy.
      process.env.PYREON_SINGLE_INSTANCE = 'silent'

      return ((await import(pathToFileURL(server).href)) as { default: Handler }).default
    },
  }
}

const status = async (handler: Handler) => (await handler(new Request('https://site.test/about'))).status

describe('the build stops when the entry certainly lacks a rule', () => {
  it('the generated entry: middleware', async () => {
    await expect(buildApp({ mode: 'ssr', middleware: [deny] })).rejects.toThrow(
      /zero\(\{ middleware \}\) in vite\.config\.ts does not reach the server[^]*Create src\/entry-server\.ts/,
    )
  }, BUILD_MS)

  it('the generated entry: a cache key', async () => {
    await expect(buildApp({ mode: 'isr', isr: { revalidate: 60, cacheKey: byHost } })).rejects.toThrow('zero({ isr: { cacheKey } })')
  }, BUILD_MS)

  it('the create-zero entry, whose own middleware only sets headers', async () => {
    await expect(buildApp({ mode: 'ssr', middleware: [deny] }, { 'entry-server.ts': TEMPLATE })).rejects.toThrow(
      'Pass it to createServer in src/entry-server.ts',
    )
  }, BUILD_MS)

  it('the generated entry: security headers', async () => {
    await expect(buildApp({ mode: 'ssr', middleware: [loggerMiddleware(), securityHeaders()] })).rejects.toThrow('zero({ middleware })')
  }, BUILD_MS)
})

it('middleware the app is no less protected without: a warning at build and at start', async () => {
  const app = await buildApp({ mode: 'ssr', middleware: [loggerMiddleware(), varyEncoding()] })
  expect(warnings()).toEqual([expect.stringContaining('Create src/entry-server.ts')])
  expect(await status(await app.load())).toBe(200)
  expect(warnings()).toHaveLength(2)
}, BUILD_MS)

describe('the built server compares when it starts', () => {
  const reExport = "export { default } from './server'\n"

  it('one config object in both files: the rules run, and nobody is warned', async () => {
    const shared = `export const config = {
  mode: 'isr',
  isr: { revalidate: 60, cacheKey: (req) => new URL(req.url).host + new URL(req.url).pathname },
  middleware: [(ctx) => (ctx.url.hostname === 'closed.test' ? new Response('denied', { status: 401 }) : undefined)],
}
`
    const entry = `import { createServer } from '@pyreon/zero/server'
${IMPORTS}import { config } from './shared'
export default createServer({ routes, routeMiddleware, apiRoutes, config })
`
    const app = await buildApp(
      { mode: 'isr', isr: { revalidate: 60, cacheKey: byHost }, middleware: [deny] },
      { 'entry-server.ts': entry, 'shared.ts': shared },
    )
    const handler = await app.load()
    const get = async (host: string) => {
      const res = await handler(new Request(`https://${host}/about`))

      return [res.status, res.headers.get('x-isr-cache')]
    }
    expect([await get('a.test'), await get('a.test'), await get('b.test'), (await get('closed.test'))[0]]).toEqual([
      [200, 'MISS'],
      [200, 'HIT'],
      [200, 'MISS'],
      401,
    ])
    expect(warnings()).toEqual([])
    expect(leftOpen).toEqual(['createServer gets the middleware', 'the ISR cache gets the `cacheKey`'])
  }, BUILD_MS)

  it('a file the build does not read: the server does not start', async () => {
    const server = `import { createServer } from '@pyreon/zero/server'
${IMPORTS}export default createServer({ routes, routeMiddleware, apiRoutes })
`
    const app = await buildApp({ mode: 'ssr', middleware: [deny] }, { 'entry-server.ts': reExport, 'server.ts': server })
    expect(warnings()).toEqual([])
    expect(leftOpen).toEqual(['createServer gets the middleware'])
    await expect(app.load()).rejects.toThrow('zero({ middleware }) in vite.config.ts does not reach the server')
  }, BUILD_MS)

  it('an entry with middleware of its own: a warning at build and at start, and its own middleware runs', async () => {
    const entry = `import { createServer } from '@pyreon/zero/server'
${IMPORTS}export default createServer({ routes, routeMiddleware, apiRoutes, middleware: [() => new Response('no', { status: 403 })] })
`
    const app = await buildApp({ mode: 'ssr', middleware: [deny] }, { 'entry-server.ts': entry })
    expect(warnings()).toHaveLength(1)
    expect(leftOpen).toEqual([])
    expect(await status(await app.load())).toBe(403)
    expect(warnings()).toHaveLength(2)
  }, BUILD_MS)

  it('a createISRHandler around the server compares its own options', async () => {
    const entry = (options: string) => `import { createISRHandler, createServer } from '@pyreon/zero/server'
${IMPORTS}export default createISRHandler(createServer({ routes, routeMiddleware, apiRoutes }), ${options})
`
    const config: ZeroConfig = { mode: 'ssr', isr: { revalidate: 60, cacheKey: byHost } }
    const keyed = await buildApp(config, {
      'entry-server.ts': entry('{ revalidate: 60, cacheKey: (req) => new URL(req.url).host + new URL(req.url).pathname }'),
    })
    expect(await status(await keyed.load())).toBe(200)
    expect(warnings()).toEqual([])
    expect(leftOpen).toEqual(['the ISR cache gets the `cacheKey`'])
    const without = await buildApp(config, { 'entry-server.ts': entry('{ revalidate: 60 }') })
    await expect(without.load()).rejects.toThrow('Pass it to createISRHandler in src/entry-server.ts')
    // `mode: 'isr'`, and a server that turns its own cache off.
    const inner = entry("{ revalidate: 60, cacheKey: (req) => req.url }").replace('apiRoutes })', "apiRoutes, config: { mode: 'ssr' } })")
    const one = await buildApp({ ...config, mode: 'isr' }, { 'entry-server.ts': inner })
    expect(await status(await one.load())).toBe(200)
    expect(warnings()).toEqual([])
  }, BUILD_MS)

  it('a second cache around something else starts without the rules of the pages, with a warning', async () => {
    const entry = `import { createISRHandler, createServer } from '@pyreon/zero/server'
${IMPORTS}const widget = createISRHandler(async () => new Response('widget'), { revalidate: 5 })
const pages = createISRHandler(createServer({ routes, routeMiddleware, apiRoutes }), { revalidate: 60, cacheKey: (req) => req.url })
export default (req) => (new URL(req.url).pathname === '/widget' ? widget(req) : pages(req))
`
    const app = await buildApp({ mode: 'ssr', isr: { revalidate: 60, cacheKey: byHost } }, { 'entry-server.ts': entry })
    const handler = await app.load()
    expect(await status(handler)).toBe(200)
    expect(await (await handler(new Request('https://site.test/widget'))).text()).toBe('widget')
    expect(warnings()).toEqual([expect.stringContaining('The server starts without it')])
  }, BUILD_MS)

  it("the app's own createServer, around the one of zero", async () => {
    const own = `import { createServer as zero } from '@pyreon/zero/server'
export const createServer = (options) => zero({ ...options, middleware: [() => new Response('no', { status: 403 })] })
`
    const entry = `import { createServer } from './create-server'
${IMPORTS}export default createServer({ routes, routeMiddleware, apiRoutes })
`
    const app = await buildApp({ mode: 'ssr', middleware: [deny] }, { 'create-server.ts': own, 'entry-server.ts': entry })
    expect(warnings()).toEqual([])
    expect(await status(await app.load())).toBe(403)
  }, BUILD_MS)
})

it('src/entry-server.tsx is the server, as in `zero dev`; .ts comes before it, and .js beside it stops the build', async () => {
  const entry = `import { createServer } from '@pyreon/zero/server'
${IMPORTS}const Missing = () => <p>missing</p>
export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  notFoundComponent: Missing,
  middleware: [() => new Response('no', { status: 403 })],
})
`
  const app = await buildApp({ mode: 'ssr' }, { 'entry-server.tsx': entry })
  expect(await status(await app.load())).toBe(403)
  const both = await buildApp({ mode: 'ssr' }, { 'entry-server.tsx': entry, 'entry-server.ts': TEMPLATE })
  expect(warnings('server entries')).toHaveLength(1)
  expect(await status(await both.load())).toBe(200)
  // TEMPLATE has no types, so it is a .js file too.
  await expect(buildApp({ mode: 'ssr' }, { 'entry-server.tsx': entry, 'entry-server.js': TEMPLATE })).rejects.toThrow(
    'src/entry-server.tsx and src/entry-server.js',
  )
}, BUILD_MS)

it('another .tsx or .js file of that name is not the server: zero generates one, with a warning', async () => {
  const render = "import { renderToString } from '@pyreon/runtime-server'\nexport default () => renderToString(<p>hi</p>)\n"
  // Vite does not build JSX in a .js file, so taking it would stop the build.
  const app = await buildApp({ mode: 'ssr' }, { 'entry-server.tsx': render, 'entry-server.js': render })
  expect(warnings('is not used')).toHaveLength(2)
  expect(await status(await app.load())).toBe(200)
}, BUILD_MS)

/** A server entry whose last line lacks its end. */
const BROKEN = `import { createServer } from '@pyreon/zero/server'
${IMPORTS}export default createServer({ routes, routeMiddleware, apiRoutes, middleware: [() => new Response('no', { status: 403 })]
`

it('a .tsx or .js server entry with a syntax error stops the build at that error', async () => {
  for (const name of ['entry-server.tsx', 'entry-server.js']) {
    await expect(buildApp({ mode: 'ssr' }, { [name]: BROKEN }), name).rejects.toThrow(new RegExp(`Expected \`}\`[^]*src/${name.replace('.', '\\.')}`))
    expect(existsSync(join(made.at(-1)!, 'dist-options/server/entry-server.js'))).toBe(false)
  }
  expect(warnings('is not used')).toEqual([])
}, BUILD_MS)

describe('`zero dev`', () => {
  /** Start the dev server, request a page, and return the status and what the terminal said about the config. */
  async function startDev(config: ZeroConfig, files: Record<string, string>): Promise<[number, string[]]> {
    const lines: string[] = []
    const logger = createLogger('silent')
    logger.warn = logger.error = (text) => void lines.push(text)
    logger.warnOnce = (text) => void (lines.includes(text) || lines.push(text))
    const server = await createViteServer({
      cacheDir: testCacheDir(),
      root: makeApp(files),
      configFile: false,
      customLogger: logger,
      plugins: [pyreon(), ...zeroPlugin(config)],
      resolve: { conditions: ['bun'] },
      server: { port: 0, host: '127.0.0.1' },
    })
    try {
      await server.listen()
      const { port } = server.httpServer!.address() as { port: number }
      const answers: number[] = []
      for (let i = 0; i < 2; i++) answers.push((await fetch(`http://127.0.0.1:${port}/about`, { headers: { accept: 'text/html' } })).status)
      expect(answers[1]).toBe(answers[0])

      return [answers[0]!, lines.filter((text) => /vite\.config|server entries|could not load/.test(text))]
    } finally {
      await server.close()
    }
  }

  it('says once, at start, what the build will say', async () => {
    expect(await startDev({ mode: 'ssr', middleware: [deny] }, {})).toEqual([200, [expect.stringContaining('The build stops until this is done.')]])
  }, BUILD_MS)

  it('shows the syntax error of a server entry', async () => {
    const [, said] = await startDev({ mode: 'ssr' }, { 'entry-server.tsx': BROKEN })
    expect(said).toEqual([expect.stringMatching(/could not load src\/entry-server\.tsx[^]*Expected `}`/)])
  }, BUILD_MS)

  it('does not start with two entries in an app with a server', async () => {
    const two = { 'entry-server.tsx': TEMPLATE, 'entry-server.js': TEMPLATE }
    await expect(startDev({ mode: 'ssr' }, two)).rejects.toThrow('2 server entries')
    expect(await startDev({ mode: 'spa' }, two)).toEqual([200, [expect.stringContaining('2 server entries')]])
  }, BUILD_MS)
})

it('an entry with a handler of its own: the build says that nothing compares', async () => {
  const entry = `import { createHandler } from '@pyreon/server'
import { createApp } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'
const App = () => createApp({ routes }).App({})
export default createHandler({ App, routes })
`
  await buildApp({ mode: 'ssr', middleware: [deny] }, { 'entry-server.ts': entry })
  expect(warnings()).toEqual([expect.stringContaining('src/entry-server.ts does not use createServer')])
}, BUILD_MS)
