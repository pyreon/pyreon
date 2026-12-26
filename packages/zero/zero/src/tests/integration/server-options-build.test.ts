/**
 * Real builds with functions in `zero({ … })`: vite.config.ts is not part of
 * the server, so an app whose server entry lacks one gets no build, or
 * a server that does not start, with the lines to add. The rule itself is
 * covered in `../config-code.test.ts`; this file covers that the build, the
 * BUILT `dist/server/entry-server.js` and `zero dev` ask it. Also what a built
 * server does with a middleware's answer (`../middleware-answer.test.ts`).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import pyreon from '@pyreon/vite-plugin'
import { build, createLogger, createServer as createViteServer } from 'vite'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { securityHeaders, varyEncoding } from '../../cache'
import type { ZeroServer } from '../../entry-server'
import { createMemoryStore } from '../../isr'
import { loggerMiddleware } from '../../logger'
import type { ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'

type Handler = ZeroServer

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
  for (const [name, source] of Object.entries(files)) {
    const file = join(root, 'src', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
  }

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
      allowSecondCopyOfRegistered({ rebind: true })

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

  it('the generated entry: the other functions of the cache', async () => {
    const isr = { revalidate: 60, store: createMemoryStore(), tagsForRequest: () => ['a'], revalidateRequest: (req: Request) => req }
    await expect(buildApp({ mode: 'isr', isr })).rejects.toThrow(/zero\(\{ isr: \{ store, revalidateRequest, tagsForRequest \} \}\)[^]*Create src\/entry-server\.ts/)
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

it('a second server entry stops the build of an app with a server', async () => {
  const both = { 'entry-server.ts': TEMPLATE, 'entry-server.tsx': TEMPLATE }
  await expect(buildApp({ mode: 'ssr' }, both)).rejects.toThrow('2 server entries: src/entry-server.ts, src/entry-server.tsx')
}, BUILD_MS)

it('the built server refuses what a middleware or an API route returns, unless it is a Response or nothing', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const app = await buildApp(
      { mode: 'ssr' },
      {
        'routes/lang.tsx': "export const middleware = (ctx) => (ctx.locals.lang = 'private-value')\nexport default () => 'the page'\n",
        'routes/set.tsx': "export const middleware = (ctx) => { ctx.locals.lang = 'en' }\nexport default () => 'the page'\n",
        'routes/api/user.ts': "export const GET = () => ({ name: 'private-value' })\n",
      },
    )
    const handler = await app.load()
    const get = async (path: string) => {
      const res = await handler(new Request(`https://site.test${path}`))

      return [res.status, await res.text()]
    }
    for (const path of ['/lang', '/_pyreon/data?path=/lang', '/api/user']) expect([path, ...(await get(path))]).toEqual([path, 500, 'Internal Server Error'])
    expect(await get('/set')).toEqual([200, expect.stringContaining('the page')])
    const lines = error.mock.calls.map((call) => String(call[0]))
    expect(lines).toEqual([
      expect.stringContaining('Middleware "middleware" of route "/lang" returned a string, which is not an answer, so the request was refused with a 500.'),
      expect.stringContaining('The GET handler of API route "/api/user" returned an object, which is not an answer'),
    ])
    expect(lines.join(' ')).not.toContain('private-value')
  } finally {
    error.mockRestore()
  }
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

  it('a createISRHandler compares its own options', async () => {
    const entry = (options: string) => `import { createHandler } from '@pyreon/server'
import { createApp, createISRHandler } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'
const App = () => createApp({ routes }).App({})
export default createISRHandler(createHandler({ App, routes }), ${options})
`
    const config: ZeroConfig = { mode: 'ssr', isr: { cacheKey: byHost } }
    const keyed = await buildApp(config, {
      'entry-server.ts': entry('{ revalidate: 60, cacheKey: (req) => new URL(req.url).host + new URL(req.url).pathname }'),
    })
    expect(await status(await keyed.load())).toBe(200)
    expect(warnings()).toEqual([])
    expect(leftOpen).toEqual(['the ISR cache gets the `cacheKey`'])
    const without = await buildApp(config, { 'entry-server.ts': entry('{ revalidate: 60 }') })
    await expect(without.load()).rejects.toThrow('Pass it to createISRHandler in src/entry-server.ts')
  }, BUILD_MS)

  it('a cache around something else than the pages starts without their rules, with a warning', async () => {
    const entry = `import { wrapServer } from '@pyreon/server'
import { createISRHandler, createServer } from '@pyreon/zero/server'
${IMPORTS}const widget = createISRHandler(async () => new Response('widget'), { revalidate: 5 })
const server = createServer({ routes, routeMiddleware, apiRoutes, config: { isr: { cacheKey: (req) => req.url } } })
export default wrapServer(server, (req) => (new URL(req.url).pathname === '/widget' ? widget(req) : server(req)))
`
    const app = await buildApp({ mode: 'isr', isr: { cacheKey: byHost } }, { 'entry-server.ts': entry })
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

/** An API route that purges through the server of the entry, which imports the API routes itself. */
const PURGING_APP = {
  'entry-server.ts': `import { createServer } from '@pyreon/zero/server'
${IMPORTS}export const server = createServer({ routes, routeMiddleware, apiRoutes })
export default server
`,
  'routes/api/page-changed.ts': `import { server } from '../../entry-server'
export const POST = async () => Response.json(await server.revalidateNow('/about'))
`,
}

describe('one page cache (#5386)', () => {
  it('an API route purges a page through the server it imports from the entry', async () => {
    const server = await (await buildApp({ mode: 'isr', isr: { revalidate: 3600 } }, PURGING_APP)).load()
    const visit = async () => {
      const res = await server(new Request('https://site.test/about'))
      await res.text()

      return res.headers.get('x-isr-cache')
    }
    expect([await visit(), await visit()]).toEqual(['MISS', 'HIT'])
    const purge = await server(new Request('https://site.test/api/page-changed', { method: 'POST' }))
    expect(await purge.json()).toEqual({ dropped: true })
    expect(await visit()).toBe('MISS')
  }, BUILD_MS)

  it('a server entry of its own has the purges of the pages that zero({ isr }) turned on', async () => {
    const entry = `import { wrapServer } from '@pyreon/server'
import { createServer } from '@pyreon/zero/server'
${IMPORTS}const server = createServer({ routes, routeMiddleware, apiRoutes })
export default wrapServer(server, async (req) => {
  const res = await server(req)
  res.headers.set('x-traced', 'yes')
  return res
})
`
    const server = await (await buildApp({ mode: 'isr', isr: { revalidate: 3600 } }, { 'entry-server.ts': entry })).load()
    const visit = async () => {
      const res = await server(new Request('https://site.test/about'))
      await res.text()

      return `${res.headers.get('x-isr-cache')} ${res.headers.get('x-traced')}`
    }
    expect([await visit(), await visit()]).toEqual(['MISS yes', 'HIT yes'])
    expect(await server.revalidateNow('/about')).toEqual({ dropped: true })
    expect([await visit(), await visit()]).toEqual(['MISS yes', 'HIT yes'])
    await server.revalidateAll()
    expect(await visit()).toBe('MISS yes')
  }, BUILD_MS)

  it('a createISRHandler around createServer stops the build; one the source does not show, the server', async () => {
    const make = `${IMPORTS}export const server = createServer({ routes, routeMiddleware, apiRoutes })\n`
    const shown = `import { createISRHandler, createServer } from '@pyreon/zero/server'\n${make}export default createISRHandler(server, { revalidate: 60 })\n`
    await expect(buildApp({ mode: 'ssr' }, { 'entry-server.ts': shown })).rejects.toThrow('config: { isr: { revalidate: … } },')
    const app = await buildApp({ mode: 'ssr' }, {
      'server.ts': `import { createServer } from '@pyreon/zero/server'\n${make}`,
      'entry-server.ts': "import { createISRHandler } from '@pyreon/zero/server'\nimport { server } from './server'\nexport default createISRHandler(server, { revalidate: 60 })\n",
    })
    await expect(app.load()).rejects.toThrow('[Pyreon] createISRHandler is around a server of createServer')
  }, BUILD_MS)
})

it('src/entry-server.tsx is the server, as in `zero dev`, and .js beside it stops the build', async () => {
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
  // TEMPLATE has no types, so it is a .js file too.
  await expect(buildApp({ mode: 'ssr' }, { 'entry-server.tsx': entry, 'entry-server.js': TEMPLATE })).rejects.toThrow(
    '2 server entries: src/entry-server.tsx, src/entry-server.js',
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
  async function startDev(
    config: ZeroConfig,
    files: Record<string, string>,
    request = (origin: string) => fetch(`${origin}/about`, { headers: { accept: 'text/html' } }),
  ): Promise<[number, string[]]> {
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
      for (let i = 0; i < 2; i++) answers.push((await request(`http://127.0.0.1:${port}`)).status)
      expect(answers[1]).toBe(answers[0])

      return [answers[0]!, lines.filter((text) => /vite\.config|server entries|could not load|not a server of createServer/.test(text))]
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

  it('runs the middleware of a server with a function around it, and names a function that hides it', async () => {
    const entry = (last: string) => `import { wrapServer } from '@pyreon/server'
import { createServer } from '@pyreon/zero/server'
${IMPORTS}const server = createServer({ routes, routeMiddleware, apiRoutes, middleware: [() => new Response('no', { status: 403 })] })
export default ${last}
`
    expect(await startDev({ mode: 'ssr' }, { 'entry-server.ts': entry('wrapServer(server, (req) => server(req))') })).toEqual([403, []])
    expect(await startDev({ mode: 'ssr' }, { 'entry-server.ts': entry('(req) => server(req)') })).toEqual([
      200,
      [expect.stringMatching(/src\/entry-server\.ts is not a server of createServer, so its middleware is NOT applied in dev\.[^]*wrapServer\(server, yourFunction\)/)],
    ])
  }, BUILD_MS)

  it('an API route can import the server from the entry, also in the first request', async () => {
    const purge = async (origin: string) => {
      const res = await fetch(`${origin}/api/page-changed`, { method: 'POST' })
      expect(await res.json()).toEqual({ dropped: false })

      return res
    }
    const entry = PURGING_APP['entry-server.ts'].replace('apiRoutes })', 'apiRoutes: [...apiRoutes] })')
    for (const app of [PURGING_APP, { ...PURGING_APP, 'entry-server.ts': entry }]) {
      expect(await startDev({ mode: 'isr', isr: { revalidate: 3600 } }, app, purge)).toEqual([200, []])
    }
  }, BUILD_MS)

  it('does not start with two entries in an app with a server', async () => {
    const two = { 'entry-server.ts': TEMPLATE, 'entry-server.js': TEMPLATE }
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
