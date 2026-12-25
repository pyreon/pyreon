/**
 * Functions in `zero({ … })` against what the server entry passes to
 * `createServer`: the rule itself, `createServer`'s check when it starts, and
 * the build's reading of an entry. The real builds are in
 * `integration/server-options-build.test.ts`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHandler, wrapServer } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { securityHeaders, varyEncoding } from '../cache'
import { compressionMiddleware } from '../compression'
import { type ConfigCode, configCode, configCodeProblem, CREATE_SERVER_ONLY, type EntryCode, GENERATED_ENTRY, ISR_HANDLER_ONLY, judgeConfigCode } from '../config-code'
import { corsMiddleware } from '../cors'
import { cspMiddleware } from '../csp'
import { createServer } from '../entry-server'
import { checkEntry, checkOtherBuild, findServerEntry, readEntrySource, reportBundle, warnInDev } from '../entry-source'
import { createISRHandler, createMemoryStore } from '../isr'
import { loggerMiddleware } from '../logger'
import { serializeServerConfig } from '../server-config'
import { zeroServerParts } from '../server-parts'
import type { ZeroConfig } from '../types'

const deny = () => new Response('denied', { status: 401 })
const cacheKey = (req: Request) => req.url
/** What an entry imports for the calls below. */
const FROM_ZERO = "import { createServer } from '@pyreon/zero/server'"
const TEMPLATE = readFileSync(resolve(import.meta.dirname, '../../../create-zero/templates/_shared/src/entry-server.ts'), 'utf-8')

/** What the build puts into the server bundle. */
const built = globalThis as { __ZERO_CONFIG_CODE__?: unknown; __ZERO_SERVER_CONFIG__?: unknown }
let warn: ReturnType<typeof vi.spyOn>
const warnings = () => warn.mock.calls.map((call: unknown[]) => String(call[0]))

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  delete built.__ZERO_CONFIG_CODE__
  delete built.__ZERO_SERVER_CONFIG__
})

describe('configCode: the functions of a config', () => {
  it.each<[string, ZeroConfig, ConfigCode | undefined]>([
    ['no functions', { mode: 'isr', isr: { revalidate: 60, cacheKey: 'path-only' }, middleware: [] }, undefined],
    ['a middleware of the app', { middleware: [deny] }, { options: ['middleware'], middleware: 'decides' }],
    ['the strongest one counts', { middleware: [loggerMiddleware(), deny, securityHeaders()] }, { options: ['middleware'], middleware: 'decides' }],
    ['a content security policy', { middleware: [cspMiddleware({ directives: {} })] }, { options: ['middleware'], middleware: 'decides' }],
    ['security headers', { middleware: [varyEncoding(), securityHeaders()] }, { options: ['middleware'], middleware: 'headers' }],
    [
      'only middleware the app is no less protected without',
      { middleware: [loggerMiddleware(), loggerMiddleware({ level: 'none' }), corsMiddleware(), compressionMiddleware(), varyEncoding()] },
      { options: ['middleware'], middleware: 'harmless' },
    ],
    ['a cache key function', { isr: { revalidate: 60, cacheKey } }, { options: ['isr.cacheKey'], middleware: 'none' }],
    ['a middleware beside empty places', { middleware: [undefined as never, deny] }, { options: ['middleware'], middleware: 'decides' }],
    ['only empty places', { middleware: [false as never, undefined as never] }, undefined],
    ['one function in place of a list', { middleware: deny as never }, { options: ['middleware'], middleware: 'decides' }],
  ])('%s', (_name, config, expected) => {
    expect(configCode(config)).toEqual(expected)
  })
})

describe('judgeConfigCode', () => {
  const entry = (own: Partial<EntryCode>): EntryCode => ({ ...GENERATED_ENTRY, ...own })
  const guard: ConfigCode = { options: ['middleware'], middleware: 'decides' }
  const headers: ConfigCode = { options: ['middleware'], middleware: 'headers' }
  const logger: ConfigCode = { options: ['middleware'], middleware: 'harmless' }
  const isr = (...names: string[]): ConfigCode => ({ options: names.map((name) => `isr.${name}`), middleware: 'none' })
  const nothing = { refuse: [], warn: [], elsewhere: false, unknown: [] }
  const open = { ...nothing, unknown: ['middleware'] }

  it.each<[string, ConfigCode, EntryCode, object]>([
    ['the generated entry has no middleware', guard, GENERATED_ENTRY, { ...nothing, refuse: ['middleware'] }],
    ['security headers are not that function', guard, entry({ middleware: 'headers' }), { ...nothing, refuse: ['middleware'] }],
    ['nor in the config', guard, entry({ configMiddleware: 'headers' }), { ...nothing, refuse: ['middleware'] }],
    ['the shared config has it', guard, entry({ configMiddleware: 'decides', middleware: 'headers' }), nothing],
    ['the entry has middleware of its own', guard, entry({ middleware: 'decides' }), { ...nothing, elsewhere: true }],
    ['the source does not say', guard, entry({ middleware: 'unknown', configMiddleware: 'unknown' }), open],
    ['the source does not say what one of them is', guard, entry({ middleware: 'unknown' }), open],
    ['the config may have it, and the entry has its own', guard, entry({ middleware: 'decides', configMiddleware: 'unknown' }), open],
    ['security headers are missing', headers, GENERATED_ENTRY, { ...nothing, refuse: ['middleware'] }],
    ['a logger does not set them', headers, entry({ configMiddleware: 'harmless', middleware: 'harmless' }), { ...nothing, refuse: ['middleware'] }],
    ['the entry sets some of its own', headers, entry({ middleware: 'headers' }), { ...nothing, elsewhere: true }],
    ['the shared config sets them', headers, entry({ configMiddleware: 'headers' }), nothing],
    ['a logger is missing', logger, GENERATED_ENTRY, { ...nothing, warn: ['middleware'] }],
    ['a logger, and the source does not say', logger, entry({ middleware: 'unknown' }), nothing],
    ['the shared config has the logger', logger, entry({ configMiddleware: 'harmless' }), nothing],
    ['cache rules', isr('cacheKey', 'responseFilter'), entry({ isr: ['cacheKey'] }), { ...nothing, refuse: ['isr.responseFilter'] }],
    ['cache rules in the entry', isr('cacheKey', 'responseFilter'), entry({ isr: ['cacheKey', 'responseFilter'] }), nothing],
    [
      'the other cache options',
      isr('store', 'revalidateRequest', 'tagsForRequest'),
      entry({ isr: ['store'] }),
      { ...nothing, refuse: ['isr.revalidateRequest', 'isr.tagsForRequest'] },
    ],
    ['cache options the source does not say', isr('cacheKey', 'store'), entry({ isr: 'unknown' }), { ...nothing, unknown: ['isr.cacheKey', 'isr.store'] }],
  ])('%s', (_name, code, own, expected) => {
    expect(judgeConfigCode(code, own)).toEqual(expected)
  })
})

describe('the server compares when it starts', () => {
  const start = (config: ZeroConfig, own: Omit<Parameters<typeof createServer>[0], 'routes'>) => {
    built.__ZERO_CONFIG_CODE__ = configCode(config)
    built.__ZERO_SERVER_CONFIG__ = serializeServerConfig(config).value

    return () => createServer({ routes: [], ...own })
  }
  const guarded: ZeroConfig = { mode: 'ssr', middleware: [deny] }
  const keyed: ZeroConfig = { mode: 'isr', isr: { revalidate: 60, cacheKey, responseFilter: () => true } }

  it('refuses without the middleware, with the option, the file and the line to add', () => {
    for (const middleware of [undefined, [], [undefined as never, false as never], [securityHeaders(), varyEncoding()]]) {
      const run = start(guarded, middleware ? { middleware } : {})
      expect(run).toThrow('[Pyreon] zero({ middleware }) in vite.config.ts does not reach the server')
      expect(run).toThrow('src/entry-server.ts')
      expect(run).toThrow('  config: { middleware: […] }, // the functions of zero({ … })')
      expect(run).toThrow('If your server already does this in another way, only remove it from zero({ … }).')
    }
  })

  it('refuses without security headers, and warns without a logger', () => {
    expect(start({ mode: 'ssr', middleware: [securityHeaders()] }, { middleware: [loggerMiddleware()] })).toThrow('zero({ middleware })')
    expect(start({ mode: 'ssr', middleware: [loggerMiddleware()] }, {})).not.toThrow()
    expect(warnings()).toEqual([expect.stringMatching(/zero\(\{ middleware \}\)[^]*config: \{ middleware: \[…\] \}/)])
  })

  it('refuses without a cache rule, and names only what is missing', () => {
    expect(start(keyed, {})).toThrow('zero({ isr: { responseFilter, cacheKey } })')
    expect(start(keyed, { config: { isr: { revalidate: 60, cacheKey } } })).toThrow('  config: { isr: { responseFilter: … } },')
    expect(start(keyed, { config: { isr: { revalidate: 60, cacheKey, responseFilter: undefined } } })).toThrow('zero({ isr: { responseFilter } })')
  })

  it('compares the options of every ISR cache, and only of a cache', () => {
    const ssr: ZeroConfig = { ...keyed, mode: 'ssr' }
    // No cache in this server: nothing to key.
    expect(start(ssr, {})).not.toThrow()
    // A route with a cache of its own in an SSR app.
    const routes = [{ path: '/a', component: () => null, meta: { renderMode: 'isr' as const } }]
    expect(() => createServer({ routes })).toThrow('Pass it to createServer')
    // A cache around the server of the package below zero.
    const plain = createHandler({ App: () => null, routes: [] })
    expect(() => createISRHandler(plain, { revalidate: 60 })).toThrow(
      /Pass it to createISRHandler[^]*createISRHandler\(handler, \{ …, responseFilter: …, cacheKey: … \}\)[^]*If your server already does this in another way/,
    )
    expect(() => createISRHandler(plain, { revalidate: 60, cacheKey, responseFilter: () => true })).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([])
  })

  it('a cache around anything else goes on without a rule, with the same text as a warning', () => {
    start({ ...keyed, mode: 'ssr' }, {})
    const render = async () => new Response('widget')
    expect(() => createISRHandler(render, { revalidate: 5 })).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([
      expect.stringMatching(/createISRHandler\(handler, \{ …, responseFilter: …, cacheKey: … \}\)[^]*in another way[^]*The server starts without it/),
    ])
  })

  it('says nothing when both files use one config object, or when there is nothing to compare', () => {
    expect(start(guarded, { config: guarded })).not.toThrow()
    expect(start(keyed, { config: keyed })).not.toThrow()
    expect(start({ mode: 'ssr' }, {})).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([])
  })

  it('hands `zero dev` the middleware of both, in the order production runs them', () => {
    const first = () => undefined
    const server = createServer({ routes: [], config: { middleware: [first] }, middleware: [deny] })
    expect(zeroServerParts(server)?.pipeline?.middleware).toEqual([first, deny])
    expect(zeroServerParts(wrapServer(server, (req) => server(req)))?.pipeline?.middleware).toEqual([first, deny])
  })

  it('warns when the entry has middleware of its own', () => {
    expect(start(guarded, { middleware: [deny] })).not.toThrow()
    expect(warnings()).toEqual([expect.stringMatching(/zero\(\{ middleware \}\) in vite\.config\.ts does not reach .* remove it from zero/)])
  })

  it.each(['store', 'tagsForRequest', 'revalidateRequest'] as const)('refuses without isr.%s, and says where it belongs', (name) => {
    const own = { store: createMemoryStore(), tagsForRequest: () => ['a'], revalidateRequest: (req: Request) => req }
    const config: ZeroConfig = { mode: 'isr', isr: { revalidate: 60, [name]: own[name] } }
    expect(start(config, {})).toThrow(
      new RegExp(`zero\\(\\{ isr: \\{ ${name} \\} \\}\\) in vite\\.config\\.ts does not reach the server[^]*createServer in src/entry-server\\.ts[^]*  config: \\{ isr: \\{ ${name}: … \\} \\},`),
    )
    expect(start(config, { config: { isr: { revalidate: 60, [name]: own[name] } } })).not.toThrow()
    // No cache in this server.
    expect(start({ ...config, mode: 'ssr' }, {})).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([])
  })
})

describe('readEntrySource', () => {
  const read = (options: string, imports = '') => readEntrySource(`${FROM_ZERO}\n${imports}\nconst routes = []\nexport default createServer(${options})`)
  const unknown: EntryCode = { middleware: 'unknown', configMiddleware: 'unknown', isr: 'unknown' }

  it.each<[string, string, EntryCode]>([
    ['the generated entry', '{ routes }', GENERATED_ENTRY],
    ['a middleware of the app', '{ routes, middleware: [guard] }', { ...GENERATED_ENTRY, middleware: 'decides' }],
    ['a list from elsewhere', '{ routes, middleware }', { ...GENERATED_ENTRY, middleware: 'decides', conditional: true }],
    ['no middleware', '{ routes, middleware: [] }', GENERATED_ENTRY],
    [
      'a config literal',
      "{ config: { middleware: [guard], isr: { cacheKey, 'store': s } } }",
      { ...GENERATED_ENTRY, configMiddleware: 'decides', isr: ['cacheKey', 'store'] },
    ],
    // It may hold anything: the server compares.
    ['a list from elsewhere in the config', '{ config: { middleware } }', { ...GENERATED_ENTRY, configMiddleware: 'unknown' }],
    ['a list with a condition in the config', '{ config: { middleware: [on && guard] } }', { ...GENERATED_ENTRY, configMiddleware: 'unknown' }],
    ['a spread list in the config', '{ config: { middleware: [guard, ...shared] } }', { ...GENERATED_ENTRY, configMiddleware: 'unknown' }],
    ['a shared config', '{ routes, config }', { ...unknown, middleware: 'none' }],
    ['shared cache options', '{ config: { isr } }', { ...GENERATED_ENTRY, isr: 'unknown' }],
    ['a spread config', '{ config: { ...shared } }', { ...unknown, middleware: 'none' }],
    ['spread cache options', '{ config: { isr: { ...shared, cacheKey } } }', { ...GENERATED_ENTRY, isr: 'unknown' }],
    ['spread options', '{ ...shared }', unknown],
    ['options from elsewhere', 'options', unknown],
    // A spread and a computed key replace what is in front of them, not what comes after.
    ['a spread after the options', '{ middleware: [guard], config: { isr: { cacheKey } }, ...shared }', unknown],
    ['a spread before the options', '{ ...shared, middleware: [guard], config: {} }', { ...GENERATED_ENTRY, middleware: 'decides' }],
    ['a computed key', '{ middleware: [], [name]: value }', unknown],
    ['a computed key in the config', '{ config: { middleware: [], [name]: value } }', { ...unknown, middleware: 'none' }],
    ['a spread after the cache options', '{ config: { isr: { revalidate: 1 }, ...shared } }', { ...unknown, middleware: 'none' }],
    // Such a server may have no cache of its own, or one around it.
    ['a mode of its own', "{ config: { mode: 'ssr', isr: { revalidate: 1 } } }", { ...GENERATED_ENTRY, isr: 'unknown' }],
    ['a list with a condition', '{ middleware: on ? [guard] : [] }', { ...GENERATED_ENTRY, middleware: 'decides', conditional: true }],
    ['one of two middleware', '{ middleware: [on ? guard : other] }', { ...GENERATED_ENTRY, middleware: 'decides', conditional: true }],
    ['a middleware with a condition', '{ middleware: [on && guard] }', { ...GENERATED_ENTRY, middleware: 'decides', conditional: true }],
    ['a spread list', '{ middleware: [...shared] }', { ...GENERATED_ENTRY, middleware: 'decides', conditional: true }],
  ])('%s', (_name, options, expected) => {
    expect(read(options)).toEqual(expected)
  })

  it('reads the createServer of zero, whatever its local name, and no other', () => {
    const own = "import { createServer } from './create-server'\nexport default createServer({ routes })"
    expect(readEntrySource(own)).toEqual(unknown)
    const http = "import { createServer } from 'node:http'\nexport const start = () => createServer({ keepAlive: true }, listener)"
    expect(readEntrySource(http)).toEqual(unknown)
    const renamed = "import { createServer as zero } from '@pyreon/zero/server'\nexport default zero({ middleware: [guard] })"
    expect(readEntrySource(`${http}\n${renamed}`)).toEqual({ ...GENERATED_ENTRY, middleware: 'decides' })
    const member = "import * as zero from '@pyreon/zero/server'\nexport default zero.createServer({ middleware: [zero.securityHeaders()] })"
    expect(readEntrySource(member)).toEqual({ ...GENERATED_ENTRY, middleware: 'headers' })
    expect(readEntrySource(member.replace('@pyreon/zero/server', './zero'))).toEqual(unknown)
  })

  it('reads the value in parentheses, and in front of a type', () => {
    for (const options of [
      '({ middleware: [guard], config: { isr: { cacheKey } } })',
      '{ middleware: [guard] as Middleware[], config: { isr: { cacheKey } satisfies ISRConfig } } satisfies CreateServerOptions',
      '<Options>{ middleware: ([guard])!, config: <ZeroConfig>{ isr: { cacheKey } } }',
    ]) {
      expect(read(options), options).toEqual({ ...GENERATED_ENTRY, middleware: 'decides', isr: ['cacheKey'] })
    }
    expect(read('options as CreateServerOptions')).toEqual(unknown)
  })

  it('knows the factories of zero by their import, not by their name', () => {
    const own = '{ routes, middleware: [log(), corsMiddleware()] }'
    const imports = (from: string) => `import { corsMiddleware, loggerMiddleware as log } from '${from}'`
    for (const from of ['@pyreon/zero', '@pyreon/zero/server']) expect(read(own, imports(from)).middleware).toBe('harmless')
    for (const from of ['./middleware', '@pyreon/zero-auth']) expect(read(own, imports(from)).middleware).toBe('decides')
    expect(read(own).middleware).toBe('decides')
    expect(read('{ config: { middleware: [log(), guard] } }', imports('@pyreon/zero/server')).configMiddleware).toBe('decides')
  })

  it('reads the kind of a factory as its mark says it', () => {
    for (const [name, mw] of Object.entries({
      securityHeaders: securityHeaders(),
      varyEncoding: varyEncoding(),
      loggerMiddleware: loggerMiddleware(),
      corsMiddleware: corsMiddleware(),
      compressionMiddleware: compressionMiddleware(),
      cspMiddleware: cspMiddleware({ directives: {} }),
    })) {
      const source = read(`{ middleware: [${name}()] }`, `import { ${name} } from '@pyreon/zero/server'`)
      expect(source.middleware, name).toBe(configCode({ middleware: [mw] })?.middleware)
    }
  })

  it('the create-zero template lists no middleware: the zero config sets the headers', () => {
    expect(readEntrySource(TEMPLATE)).toEqual(GENERATED_ENTRY)
  })

  it('an entry without createServer, with two, or one that does not parse, says nothing', () => {
    const broken = ['export default {', 'return 1'].map((end) => `${FROM_ZERO}\ncreateServer({}); ${end}`)
    for (const source of ["export { default } from './server'", `${FROM_ZERO}\ncreateServer({}); createServer({})`, ...broken]) {
      expect(readEntrySource(source)).toEqual(unknown)
    }
  })
})

describe('the server entry of an app', () => {
  const guarded: ZeroConfig = { mode: 'ssr', middleware: [deny] }
  const keyed: ZeroConfig = { isr: { revalidate: 60, cacheKey } }
  let root: string

  const write = (name: string, source: string): string => {
    writeFileSync(join(root, 'src', name), source)

    return `src/${name}`
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zero-entry-'))
    mkdirSync(join(root, 'src'))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  /** What `findServerEntry` answers, and what it says. */
  const find = (config: ZeroConfig = { mode: 'ssr' }) => {
    const said: string[] = []

    return [findServerEntry(root, config, (text) => said.push(text)), said]
  }
  const SERVER = `${FROM_ZERO}\nexport default createServer({ routes })`

  it('is src/entry-server.ts, whatever is in it', () => {
    expect(find()).toEqual([undefined, []])
    for (const source of [SERVER, "export { default } from './server'", 'export function render() {}', 'export default {']) {
      expect([write('entry-server.ts', source), find()]).toEqual(['src/entry-server.ts', ['src/entry-server.ts', []]])
    }
  })

  it('is a .tsx or .js file with a default export and an import from zero or @pyreon/server', () => {
    const sources = [
      SERVER,
      "import * as zero from '@pyreon/zero/server'\nconst server = zero.createServer({})\nexport { server as default }",
      "import { createHandler } from '@pyreon/server'\nexport default createHandler({ App, routes })",
      "import zero from '@pyreon/zero'\nexport { default } from './server'\nzero()",
    ]
    for (const file of ['src/entry-server.tsx', 'src/entry-server.js']) {
      for (const source of sources) {
        writeFileSync(join(root, file), source)
        expect(find(), source).toEqual([file, []])
      }
      rmSync(join(root, file))
    }
  })

  it('is no other .tsx or .js file: zero generates the server, and says so', () => {
    const others: [name: string, source: string, reason: string][] = [
      ['entry-server.tsx', "import { renderToString } from '@pyreon/runtime-server'\nexport default () => renderToString(<App />)", 'does not look like'],
      ['entry-server.tsx', "import { createServer } from '@pyreon/zero/server'\nexport const render = () => createServer({})", 'does not look like'],
      ['entry-server.tsx', "import type { Middleware } from '@pyreon/server'\nimport { type ZeroConfig } from '@pyreon/zero'\nexport default () => null", 'does not look like'],
      ['entry-server.tsx', `${FROM_ZERO}\nexport default interface A {}`, 'does not look like'],
      ['entry-server.tsx', "import { a } from '@pyreon/zero-auth'\nimport { b } from '@pyreon/server-tools'\nexport default a(b)", 'does not look like'],
      ['entry-server.js', "export { default } from './server'", 'does not look like'],
      ['entry-server.js', 'export default {}', 'does not look like'],
      // Vite does not build JSX in a .js file, and no file with a syntax error.
      ['entry-server.js', "import { renderToString } from '@pyreon/runtime-server'\nexport default () => renderToString(<App />)", 'does not parse'],
      ...[
        "import { createServer } from 'vite'\nimport { securityHeaders } from '@pyreon/zero/server'",
        "import { createServer } from '@pyreon/zero-auth'\nimport { createHandler } from '@pyreon/server-tools'",
        "import { createServer } from '@pyreon/server'\nimport { createHandler } from '@pyreon/zero'",
        "import type { createServer } from '@pyreon/zero/server'",
        `// ${FROM_ZERO}`,
        `/*\n${FROM_ZERO}\n*/`,
        `const text = "${FROM_ZERO}"`,
        "import * as zero from '@pyreon/zero'",
        "import http from 'node:http'\nimport { securityHeaders } from '@pyreon/zero/server'\nhttp.createServer(app)",
      ].map((imports): [string, string, string] => ['entry-server.tsx', `${imports}\nexport default render({`, 'does not parse']),
    ]
    for (const [name, source, reason] of others) {
      const file = write(name, source)
      expect(find(), source).toEqual([undefined, [expect.stringMatching(new RegExp(`${file} is not used, because it ${reason}.*zero generates the server.*move the file to src/entry-server\\.ts`))]])
      rmSync(join(root, file))
    }
    // The other one is the server.
    write('entry-server.tsx', 'export const render = () => null')
    write('entry-server.js', SERVER)
    expect(find()).toEqual(['src/entry-server.js', []])
    write('entry-server.js', 'export const render = () => null')
    expect(find()).toEqual([undefined, [expect.stringContaining('.tsx is not used'), expect.stringContaining('.js is not used')]])
  })

  it('is a .tsx or .js file that imports createServer and does not parse: the build stops at its error', () => {
    const sources = [
      `${FROM_ZERO}\nexport default createServer({ middleware: [guard]`,
      `/* the server */ import {\n  createServer, // zero's own; the default\n  createISRHandler,\n} from "@pyreon/zero"\nexport default {`,
      `import { a } from './a';import { createServer as make } from '@pyreon/zero/server';export default make({`,
      `import { a } from './a\n${FROM_ZERO}\nexport default createServer({})`,
      "import { createServer from '@pyreon/zero/server'\nexport default createServer({})",
      "import { createServer } from '@pyreon/zero/server\nexport default createServer({})",
      "import * as zero from '@pyreon/zero/server'\nexport default zero.createServer({",
      "import { createHandler } from '@pyreon/server'\nexport default createHandler({",
      "import * as server from '@pyreon/server'\nexport default server.createHandler({",
      `\uFEFF${FROM_ZERO}\r\nexport default createServer({`,
    ]
    for (const file of ['src/entry-server.tsx', 'src/entry-server.js']) {
      for (const source of sources) {
        writeFileSync(join(root, file), source)
        expect(find(), source).toEqual([file, []])
        expect(checkEntry(guarded, root, file, false)?.unknown).toEqual(['middleware'])
      }
      rmSync(join(root, file))
    }
    // JSX or a type is an error in a .js file only.
    for (const line of ['const Page = () => <p />', 'const options: object = {}']) {
      expect([write('entry-server.js', `${FROM_ZERO}\n${line}\nexport default createServer({})`), find()]).toEqual(['src/entry-server.js', ['src/entry-server.js', []]])
    }
  })

  it('is one file: a second server is an error in an app with a server, and a warning without one', () => {
    const FILES = ['entry-server.ts', 'entry-server.tsx', 'entry-server.js']
    for (const names of [FILES.slice(0, 2), [FILES[0]!, FILES[2]!], FILES.slice(1), FILES]) {
      const files = names.map((name) => write(name, SERVER))
      const text = `This app has ${files.length} server entries: ${files.join(', ')}. Only one can be the server: keep one and remove the rest.`
      for (const mode of ['ssr', 'isr', undefined] as const) expect(() => find(mode ? { mode } : {}), text).toThrow(text)
      for (const mode of ['ssg', 'spa'] as const) expect(find({ mode })).toEqual([files[0], [`[Pyreon] ${text}`]])
      for (const file of files) rmSync(join(root, file))
    }
    write('entry-server.ts', SERVER)
    write('entry-server.js', 'export const render = () => null')
    expect(find()).toEqual(['src/entry-server.ts', []])
  })

  it('stops the build when there is none, with the whole file to create', () => {
    expect(() => checkEntry(guarded, root, undefined, false)).toThrow('Create src/entry-server.ts')
    expect(() => checkEntry(guarded, root, undefined, false)).toThrow("import { routes } from 'virtual:zero/routes'")
  })

  it('stops the build when it spells out that the rule is missing, and is named', () => {
    expect(() => checkEntry(guarded, root, write('entry-server.ts', TEMPLATE), false)).toThrow('Pass it to createServer in src/entry-server.ts')
    const jsx = `${FROM_ZERO}\nconst Page = () => <p>hi</p>\nexport default createServer({ routes, notFoundComponent: Page })`
    expect(() => checkEntry(guarded, root, write('entry-server.tsx', jsx), false)).toThrow('Pass it to createServer in src/entry-server.tsx')
  })

  it('leaves to the server what the source does not say', () => {
    for (const source of [`${FROM_ZERO}\nexport default createServer({ routes, config })`, "export { default } from './server'"]) {
      expect(checkEntry(guarded, root, write('entry-server.js', source), false)).toEqual({
        code: { options: ['middleware'], middleware: 'decides', entry: 'src/entry-server.js' },
        unknown: ['middleware'],
        cached: false,
      })
    }
    expect(warnings()).toEqual([])
  })

  it('warns about middleware of its own, and says when the list depends on something else', () => {
    const own = (list: string) => {
      warn.mockClear()
      expect(checkEntry(guarded, root, write('entry-server.ts', `${FROM_ZERO}\nexport default createServer({ middleware: ${list} })`), false)?.unknown).toEqual([])

      return warnings()
    }
    expect(own('[guard]')).toEqual([expect.stringMatching(/check that it is in src\/entry-server\.ts, then remove it from zero\(\{ … \}\)\.$/)])
    expect(own('on ? [guard] : []')).toEqual([expect.stringContaining('The server does not start when this list is weaker than the one in zero({ … }).')])
  })

  describe('says after the bundle what the source did not say', () => {
    const all = ['middleware', 'isr.cacheKey', 'isr.responseFilter']
    /** What the build says about a bundle with these texts in a chunk. */
    const report = async (texts: string[], more: { options?: string[]; unknown?: string[]; cached?: boolean } = {}) => {
      const said: string[] = []
      write('entry-server.js', 'export default 1')
      write('chunk.js', `const text = ${JSON.stringify(texts)}`)
      const { options = all, unknown = options, cached = false } = more
      await reportBundle({ code: { options, middleware: 'decides', entry: 'src/entry-server.ts' }, unknown, cached }, join(root, 'src'), (text) => said.push(text))

      return said
    }
    const line = (what: string) =>
      `[Pyreon] The build cannot tell from src/entry-server.ts whether ${what} of zero({ … }). The server compares when it starts, and does not start without it.`
    const middleware = line('createServer gets the middleware')
    const rules = line('the ISR cache gets the `cacheKey`, `responseFilter`')

    it('createServer compares its middleware, and the options of its cache when it has one', async () => {
      expect(await report([CREATE_SERVER_ONLY])).toEqual([middleware])
      expect(await report([CREATE_SERVER_ONLY], { cached: true })).toEqual([middleware, rules])
      expect(await report([CREATE_SERVER_ONLY], { cached: true, unknown: ['isr.cacheKey'] })).toEqual([line('the ISR cache gets the `cacheKey`')])
      expect(await report([CREATE_SERVER_ONLY], { cached: true, unknown: [] })).toEqual([])
      expect(warnings()).toEqual([])
    })

    it('createISRHandler compares its options', async () => {
      expect(await report([CREATE_SERVER_ONLY, ISR_HANDLER_ONLY], { unknown: ['isr.cacheKey', 'isr.responseFilter'] })).toEqual([rules])
      expect(await report([ISR_HANDLER_ONLY], { options: ['isr.cacheKey'] })).toEqual([line('the ISR cache gets the `cacheKey`')])
      expect(warnings()).toEqual([])
    })

    it('a handler of its own compares nothing', async () => {
      expect(await report([], { cached: true })).toEqual([])
      expect(warnings()).toEqual([expect.stringContaining('src/entry-server.ts does not use createServer')])
    })
  })

  it('needs the cache options when createServer has a cache', () => {
    expect(() => checkEntry(keyed, root, undefined, true)).toThrow('zero({ isr: { cacheKey } })')
    const tagged: ZeroConfig = { isr: { revalidate: 60, store: createMemoryStore(), tagsForRequest: () => [], revalidateRequest: (req) => req } }
    expect(() => checkEntry(tagged, root, undefined, true)).toThrow(/zero\(\{ isr: \{ store, revalidateRequest, tagsForRequest \} \}\)[^]*Create src\/entry-server\.ts/)
    const own = write('entry-server.ts', `${FROM_ZERO}\nexport default createServer({ routes, config: { isr: { store } } })`)
    expect(() => checkEntry(tagged, root, own, true)).toThrow(/zero\(\{ isr: \{ revalidateRequest, tagsForRequest \} \}\)[^]*Pass it to createServer in src\/entry-server\.ts/)
    rmSync(join(root, own))
    expect(warnings()).toEqual([])
    expect(checkEntry(keyed, root, undefined, false)?.code).toEqual({ options: ['isr.cacheKey'], middleware: 'none' })
    // An entry may have a cache around its server.
    checkEntry(keyed, root, write('entry-server.ts', TEMPLATE), false)
    expect(warnings()).toEqual([expect.stringMatching(/isr: \{ cacheKey \} in zero\(\{ … \}\) does nothing.*no ISR cache/)])
  })

  it('`zero dev` prints what stops the build, and goes on', async () => {
    const dev = async (config: ZeroConfig, file?: string) => {
      const said: string[] = []
      await warnInDev(config, root, file, (text) => said.push(text))

      return said
    }
    expect(await dev(guarded)).toEqual([expect.stringMatching(/zero\(\{ middleware \}\)[^]*Create src\/entry-server\.ts[^]*The build stops until this is done\./)])
    expect(await dev({ mode: 'ssg', middleware: [deny] })).toEqual([expect.stringContaining("`mode: 'ssg'` writes static files")])
    expect(await dev({ ...keyed, mode: 'isr' })).toEqual([expect.stringContaining('config: { isr: { cacheKey: … } }')])
    // A route with a cache in an SSR app.
    expect(await dev({ ...keyed, mode: 'ssr' })).toEqual([expect.stringContaining('no ISR cache')])
    mkdirSync(join(root, 'src/routes'))
    write('routes/index.tsx', "export const renderMode = 'isr'\nexport default () => null")
    expect(await dev({ ...keyed, mode: 'ssr' })).toEqual([expect.stringContaining('The build stops until this is done.')])
    const own = write('entry-server.ts', `${FROM_ZERO}\nexport default createServer({ config })`)
    expect([await dev(guarded, own), await dev({ mode: 'ssr' })]).toEqual([[], []])
    expect(warnings()).toEqual([])
  })

  it('the lines it prints are an entry the build reads back as complete', () => {
    const lines = configCodeProblem(['middleware', 'isr.cacheKey'], 'new file').split('\n').filter((line) => line.startsWith('  ')).join('\n')
    const written = lines.replace('[…]', '[guard]').replace('cacheKey: …', 'cacheKey: byHost')
    expect(readEntrySource(written)).toEqual({ middleware: 'none', configMiddleware: 'decides', isr: ['cacheKey'] })
  })
})

describe('checkOtherBuild', () => {
  const build = (ssr: boolean) => ({ build: { ssr }, define: {} as Record<string, unknown> })

  it('`vite build --ssr` hands the names to createServer', () => {
    const target = build(true)
    checkOtherBuild({ mode: 'ssr', middleware: [deny] }, target)
    expect(target.define.__ZERO_CONFIG_CODE__).toBe('{"options":["middleware"],"middleware":"decides"}')
    expect(warnings()).toEqual([])
  })

  it.each(['ssg', 'spa'] as const)('mode %s writes files that no middleware stands in front of', (mode) => {
    checkOtherBuild({ mode, middleware: [deny] }, build(false))
    expect(warnings()).toEqual([expect.stringContaining(`\`mode: '${mode}'\` writes static files`)])
  })

  it('says nothing about a client build with a server, or without middleware', () => {
    checkOtherBuild({ mode: 'ssr', middleware: [deny] }, build(false))
    checkOtherBuild({ mode: 'ssg' }, build(false))
    expect(warnings()).toEqual([])
  })
})
