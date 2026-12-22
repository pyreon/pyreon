/**
 * Functions in `zero({ … })` against what the server entry passes to
 * `createServer`: the rule itself, `createServer`'s check when it starts, and
 * the build's reading of an entry. The real builds are in
 * `integration/server-options-build.test.ts`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { securityHeaders, varyEncoding } from '../cache'
import { compressionMiddleware } from '../compression'
import { type ConfigCode, configCode, configCodeProblem, type EntryCode, GENERATED_ENTRY, judgeConfigCode } from '../config-code'
import { corsMiddleware } from '../cors'
import { cspMiddleware } from '../csp'
import { createServer, PIPELINE_OPTIONS, type PipelineTaggedHandler } from '../entry-server'
import { checkEntry, checkOtherBuild, findServerEntry, readEntrySource } from '../entry-source'
import { createISRHandler } from '../isr'
import { loggerMiddleware } from '../logger'
import { serializeServerConfig } from '../server-config'
import type { ZeroConfig } from '../types'

const deny = () => new Response('denied', { status: 401 })
const cacheKey = (req: Request) => req.url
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
  const nothing = { refuse: [], warn: [], elsewhere: false }

  it.each<[string, ConfigCode, EntryCode, object]>([
    ['the generated entry has no middleware', guard, GENERATED_ENTRY, { ...nothing, refuse: ['middleware'] }],
    ['security headers are not that function', guard, entry({ middleware: 'headers' }), { ...nothing, refuse: ['middleware'] }],
    ['nor in the config', guard, entry({ configMiddleware: 'headers' }), { ...nothing, refuse: ['middleware'] }],
    ['the shared config has it', guard, entry({ configMiddleware: 'decides', middleware: 'headers' }), nothing],
    ['the entry has middleware of its own', guard, entry({ middleware: 'decides' }), { ...nothing, elsewhere: true }],
    ['the source does not say', guard, entry({ middleware: 'unknown', configMiddleware: 'unknown' }), nothing],
    ['the source does not say what one of them is', guard, entry({ middleware: 'unknown' }), nothing],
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
      { ...nothing, warn: ['isr.revalidateRequest', 'isr.tagsForRequest'] },
    ],
    ['cache options the source does not say', isr('cacheKey', 'store'), entry({ isr: 'unknown' }), nothing],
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
    for (const middleware of [undefined, [], [securityHeaders(), varyEncoding()]]) {
      const run = start(guarded, middleware ? { middleware } : {})
      expect(run).toThrow('[Pyreon] zero({ middleware }) in vite.config.ts does not reach the server')
      expect(run).toThrow('src/entry-server.ts')
      expect(run).toThrow('  config: { middleware: […] }, // the functions of zero({ … })')
    }
  })

  it('refuses without security headers, and warns without a logger', () => {
    expect(start({ mode: 'ssr', middleware: [securityHeaders()] }, { middleware: [loggerMiddleware()] })).toThrow('zero({ middleware })')
    expect(start({ mode: 'ssr', middleware: [loggerMiddleware()] }, {})).not.toThrow()
    expect(warnings()).toEqual([expect.stringMatching(/zero\(\{ middleware \}\)[^]*config: \{ middleware: \[…\] \}[^]*an error in 0\.60/)])
  })

  it('refuses without a cache rule, and names only what is missing', () => {
    expect(start(keyed, {})).toThrow('zero({ isr: { responseFilter, cacheKey } })')
    expect(start(keyed, { config: { isr: { revalidate: 60, cacheKey } } })).toThrow('  config: { isr: { responseFilter: … } },')
    expect(start(keyed, { config: { isr: { revalidate: 60, cacheKey, responseFilter: undefined } } })).toThrow('zero({ isr: { responseFilter } })')
  })

  it('compares the options of every ISR cache, and only of a cache', () => {
    const ssr: ZeroConfig = { ...keyed, mode: 'ssr' }
    const render = async () => new Response('page')
    // No cache in this server: nothing to key.
    expect(start(ssr, {})).not.toThrow()
    // A route with a cache of its own in an SSR app.
    const routes = [{ path: '/a', component: () => null, meta: { renderMode: 'isr' as const } }]
    expect(() => createServer({ routes })).toThrow('Pass it to createServer')
    // A cache around the server.
    expect(() => createISRHandler(render, { revalidate: 60 })).toThrow('createISRHandler(handler, { …, responseFilter: …, cacheKey: … })')
    expect(() => createISRHandler(render, { revalidate: 60, cacheKey, responseFilter: () => true })).not.toThrow()
  })

  it('says nothing when both files use one config object, or when there is nothing to compare', () => {
    expect(start(guarded, { config: guarded })).not.toThrow()
    expect(start(keyed, { config: keyed })).not.toThrow()
    expect(start({ mode: 'ssr' }, {})).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([])
  })

  it('hands `zero dev` the middleware of both, in the order production runs them', () => {
    const first = () => undefined
    const server = createServer({ routes: [], config: { middleware: [first] }, middleware: [deny] }) as PipelineTaggedHandler
    expect(server[PIPELINE_OPTIONS]?.middleware).toEqual([first, deny])
  })

  it('warns when the entry has middleware of its own', () => {
    expect(start(guarded, { middleware: [deny] })).not.toThrow()
    expect(warnings()).toEqual([expect.stringMatching(/zero\(\{ middleware \}\) in vite\.config\.ts does not reach .* remove it from zero/)])
  })

  it('warns about an option that is not a rule', () => {
    expect(start({ mode: 'isr', isr: { revalidate: 60, tagsForRequest: () => ['a'] } }, {})).not.toThrow()
    expect(warnings().filter((text) => text.includes('vite.config'))).toEqual([expect.stringMatching(/isr: \{ tagsForRequest \}[^]*an error in 0\.60/)])
  })
})

describe('readEntrySource', () => {
  const read = (options: string, imports = '') => readEntrySource(`${imports}\nconst routes = []\nexport default createServer(${options})`)
  const unknown: EntryCode = { middleware: 'unknown', configMiddleware: 'unknown', isr: 'unknown' }

  it.each<[string, string, EntryCode]>([
    ['the generated entry', '{ routes }', GENERATED_ENTRY],
    ['a middleware of the app', '{ routes, middleware: [guard] }', { ...GENERATED_ENTRY, middleware: 'decides' }],
    ['a list from elsewhere', '{ routes, middleware }', { ...GENERATED_ENTRY, middleware: 'decides' }],
    ['no middleware', '{ routes, middleware: [] }', GENERATED_ENTRY],
    [
      'a config literal',
      "{ config: { middleware: [guard], isr: { cacheKey, 'store': s } } }",
      { ...GENERATED_ENTRY, configMiddleware: 'decides', isr: ['cacheKey', 'store'] },
    ],
    ['a shared config', '{ routes, config }', { ...unknown, middleware: 'none' }],
    ['shared cache options', '{ config: { isr } }', { ...GENERATED_ENTRY, isr: 'unknown' }],
    ['a spread config', '{ config: { ...shared } }', { ...unknown, middleware: 'none' }],
    ['spread cache options', '{ config: { isr: { ...shared, cacheKey } } }', { ...GENERATED_ENTRY, isr: 'unknown' }],
    ['spread options', '{ ...shared }', unknown],
    ['options from elsewhere', 'options', unknown],
  ])('%s', (_name, options, expected) => {
    expect(read(options)).toEqual(expected)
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

  it('the create-zero template sets headers only', () => {
    expect(readEntrySource(TEMPLATE)).toEqual({ ...GENERATED_ENTRY, middleware: 'headers' })
  })

  it('an entry without createServer, with two, or one that does not parse, says nothing', () => {
    for (const source of ["export { default } from './server'", 'createServer({}); createServer({})', 'export default {']) {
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

  it('is one of three names, and never two of them', () => {
    expect(findServerEntry(root)).toBeUndefined()
    for (const name of ['entry-server.ts', 'entry-server.tsx', 'entry-server.js']) {
      const file = write(name, '')
      expect(findServerEntry(root)).toBe(file)
      rmSync(join(root, file))
    }
    write('entry-server.ts', '')
    write('entry-server.tsx', '')
    expect(() => findServerEntry(root)).toThrow('2 server entries: src/entry-server.ts and src/entry-server.tsx')
  })

  it('stops the build when there is none, with the whole file to create', () => {
    expect(() => checkEntry(guarded, root, undefined, false)).toThrow('Create src/entry-server.ts')
    expect(() => checkEntry(guarded, root, undefined, false)).toThrow("import { routes } from 'virtual:zero/routes'")
  })

  it('stops the build when it spells out that the rule is missing, and is named', () => {
    expect(() => checkEntry(guarded, root, write('entry-server.ts', TEMPLATE), false)).toThrow('Pass it to createServer in src/entry-server.ts')
    const jsx = 'const Page = () => <p>hi</p>\nexport default createServer({ routes, notFoundComponent: Page })'
    expect(() => checkEntry(guarded, root, write('entry-server.tsx', jsx), false)).toThrow('Pass it to createServer in src/entry-server.tsx')
  })

  it('leaves to the server what the source does not say', () => {
    for (const source of ['export default createServer({ routes, config })', "export { default } from './server'"]) {
      expect(checkEntry(guarded, root, write('entry-server.js', source), false)).toEqual({
        options: ['middleware'],
        middleware: 'decides',
        entry: 'src/entry-server.js',
      })
    }
    expect(warnings()).toEqual([])
  })

  it('needs the cache options when createServer has a cache', () => {
    expect(() => checkEntry(keyed, root, undefined, true)).toThrow('zero({ isr: { cacheKey } })')
    expect(checkEntry(keyed, root, undefined, false)).toEqual({ options: ['isr.cacheKey'], middleware: 'none' })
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
