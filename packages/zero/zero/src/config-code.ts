/**
 * Functions written in `zero({ … })`.
 *
 * vite.config.ts is not part of the server, so a function in it never runs
 * there. The build passes the NAMES of those options to the server bundle
 * (`__ZERO_CONFIG_CODE__`), and there `createServer` compares its middleware
 * and every ISR cache its options with them. When an app is less protected
 * without one that exists in vite.config.ts only (middleware that may refuse a
 * request or sets security headers, `isr.cacheKey`, `isr.responseFilter`), the
 * server does not start. The others give a warning.
 */
import type { Middleware } from '@pyreon/server'
import { listMiddleware, serializeServerConfig } from './server-config'
import { doesNotProtect, isHeaderOnlyMiddleware } from './shared-cache-gate'
import type { ZeroConfig } from './types'

/** The functions of one `zero({ … })` config. */
export interface ConfigCode {
  /** Their config paths: `middleware`, `isr.cacheKey`, … */
  options: string[]
  /** What `middleware` can do. */
  middleware: MiddlewareKind
  /** The app's server entry when it is not `src/entry-server.ts`. */
  entry?: string
}

/** The server entry that messages name when the app has none. */
export const DEFAULT_ENTRY = 'src/entry-server.ts'

/**
 * What a list of middleware can do, by its strongest function, weakest first:
 * nothing, nothing an app is less protected without (`varyEncoding()`,
 * `loggerMiddleware()`, …), set the headers of `securityHeaders()`, or decide
 * about a request, which any other function may.
 */
const STRENGTH = ['none', 'harmless', 'headers', 'decides'] as const

/** `unknown`: the build cannot read it from the entry's source. */
export type MiddlewareKind = (typeof STRENGTH)[number] | 'unknown'

/** The strongest of `kinds`; `none` for an empty list. */
export const strongest = (kinds: readonly (typeof STRENGTH)[number][]): (typeof STRENGTH)[number] =>
  STRENGTH[Math.max(0, ...kinds.map((kind) => STRENGTH.indexOf(kind)))] as (typeof STRENGTH)[number]

/** What a server entry passes to `createServer`. What is `unknown` is not judged. */
export interface EntryCode {
  /** `createServer({ middleware })` */
  middleware: MiddlewareKind
  /** `createServer({ config: { middleware } })`: the same option, in a config both files share. */
  configMiddleware: MiddlewareKind
  /** The options of `createServer({ config: { isr } })`. */
  isr: readonly string[] | 'unknown'
  /** `middleware` depends on something the source does not say: `[condition && auth]`, a list from elsewhere. */
  conditional?: true
}

export interface CodeVerdict {
  /** A rule the entry does not have: no server without it. */
  refuse: string[]
  /** Has no effect, and the app is no less protected without it. */
  warn: string[]
  /** The entry has middleware that may be the same; only its author knows. */
  elsewhere: boolean
  /** Rules the source does not say anything about; the server compares when it starts. */
  unknown: string[]
}

/** Without one of these, a cache would share pages the app meant to keep apart. */
const CACHE_RULES: readonly string[] = ['isr.cacheKey', 'isr.responseFilter']

/** The generated entry: `createServer({ routes, routeMiddleware, apiRoutes })`. */
export const GENERATED_ENTRY: EntryCode = { middleware: 'none', configMiddleware: 'none', isr: [] }

/** What `middleware` can do, judged by the functions themselves. */
const kindOf = (middleware: readonly Middleware[] | undefined): MiddlewareKind =>
  strongest(listMiddleware(middleware).map((mw) => (doesNotProtect(mw) ? 'harmless' : isHeaderOnlyMiddleware(mw) ? 'headers' : 'decides')))

/** The functions in `config`, or `undefined` when it holds none. */
export function configCode(config: ZeroConfig): ConfigCode | undefined {
  const { dropped } = serializeServerConfig(config)

  return dropped.length === 0 ? undefined : { options: dropped, middleware: kindOf(config.middleware) }
}

/**
 * Does the entry have the middleware of `zero({ … })`? Functions cannot be
 * compared, so a list in the entry that is as strong may be the same one
 * (`elsewhere`), and a weaker one is not.
 */
function judgeMiddleware(code: ConfigCode, entry: EntryCode, verdict: CodeVerdict): void {
  const enough = (kind: MiddlewareKind): boolean => kind !== 'unknown' && STRENGTH.indexOf(kind) >= STRENGTH.indexOf(code.middleware as 'none')
  if (enough(entry.configMiddleware)) return
  const isRule = code.middleware !== 'harmless'
  if (entry.configMiddleware !== 'unknown' && enough(entry.middleware)) verdict.elsewhere = true
  else if (entry.configMiddleware !== 'unknown' && entry.middleware !== 'unknown') verdict[isRule ? 'refuse' : 'warn'].push('middleware')
  else if (isRule) verdict.unknown.push('middleware')
}

export function judgeConfigCode(code: ConfigCode, entry: EntryCode): CodeVerdict {
  const verdict: CodeVerdict = { refuse: [], warn: [], elsewhere: false, unknown: [] }
  for (const option of code.options) {
    if (option === 'middleware') judgeMiddleware(code, entry, verdict)
    else if (entry.isr === 'unknown') {
      if (CACHE_RULES.includes(option)) verdict.unknown.push(option)
    } else if (!entry.isr.includes(option.slice('isr.'.length))) {
      verdict[CACHE_RULES.includes(option) ? 'refuse' : 'warn'].push(option)
    }
  }

  return verdict
}

/** The names of `options` under `isr`. */
export const isrNames = (options: readonly string[]): string[] =>
  options.filter((option) => option.startsWith('isr.')).map((option) => option.slice('isr.'.length))

/** `middleware, isr: { cacheKey, store }` */
function listOptions(options: readonly string[]): string {
  const isr = isrNames(options)

  return [...(options.includes('middleware') ? ['middleware'] : []), ...(isr.length > 0 ? [`isr: { ${isr.join(', ')} }`] : [])].join(', ')
}

/** Where the functions have to go: a file the app does not have yet, or a call in the one it has. */
type Place = 'new file' | 'createServer' | 'createISRHandler'

const NEW_FILE = [
  "import { createServer } from '@pyreon/zero/server'",
  "import { apiRoutes } from 'virtual:zero/api-routes'",
  "import { routeMiddleware } from 'virtual:zero/route-middleware'",
  "import { routes } from 'virtual:zero/routes'",
  '',
  'export default createServer({',
  '  routes,',
  '  routeMiddleware,',
  '  apiRoutes,',
]

/** The lines to add for `options`. `isr` needs its `revalidate` in every config. */
function linesFor(options: readonly string[], place: Place): string[] {
  const isr = isrNames(options).map((name) => `${name}: …`)
  const comment = '// the functions of zero({ … })'
  if (place === 'createISRHandler') return [`export default createISRHandler(handler, { …, ${isr.join(', ')} }) ${comment}`]
  const code = [
    ...(options.includes('middleware') ? ['middleware: […]'] : []),
    ...(isr.length > 0 ? [`isr: { ${['revalidate: …', ...isr].join(', ')} }`] : []),
  ]

  return [
    ...(place === 'new file' ? NEW_FILE : ['export default createServer({', '  // … what it passes today, and:']),
    `  config: { ${code.join(', ')} }, ${comment}`,
    '})',
  ]
}

/** `zero({ middleware }) in vite.config.ts does not reach the server, …` */
const nameOptions = (options: readonly string[]): string =>
  `[Pyreon] zero({ ${listOptions(options)} }) in vite.config.ts does not reach the server, neither in \`zero dev\` nor in production.`

/** What is wrong with `options` and how to fix it. */
export function configCodeProblem(options: readonly string[], place: Place, entry: string = DEFAULT_ENTRY): string {
  const action = place === 'new file' ? `Create ${entry}` : `Pass it to ${place} in ${entry}`
  const lines = linesFor(options, place).map((line) => (line ? `  ${line}` : line))

  return `${nameOptions(options)} ${action} and remove it from zero({ … }):\n\n${lines.join('\n')}\n\nSee https://pyreon.dev/docs/ssr#where-configuration-lives`
}

/** Prints one text. */
export type Warn = (text: string) => void

// oxlint-disable-next-line no-console
export const consoleWarn: Warn = (text) => console.warn(text)

/** Where a missing rule is printed and does not stop anything: how, and what else to say. */
export interface GoesOn {
  warn: Warn
  more: string
}

/** Throw for a missing rule (or print it, when it `goesOn`), and print what has no effect. */
export function reportConfigCode(verdict: CodeVerdict, place: Place, entry?: string, goesOn?: GoesOn): void {
  if (verdict.refuse.length > 0) {
    const text = `${configCodeProblem(verdict.refuse, place, entry)}\nIf your server already does this in another way, only remove it from zero({ … }).`
    if (!goesOn) throw new Error(text)
    goesOn.warn(`${text}\n${goesOn.more}`)
  }
  if (verdict.warn.length > 0) (goesOn?.warn ?? consoleWarn)(`${configCodeProblem(verdict.warn, place, entry)}\nThis will be an error in 0.60.`)
}

/** Only `createServer` has this text in a server bundle; `entry-source.ts` looks for it there. */
export const CREATE_SERVER_ONLY = 'Only the middleware that the server entry passes to createServer runs:'

/** `more`: what else to say about this list. */
export function warnMiddlewareElsewhere(entry: string = DEFAULT_ENTRY, warn: Warn = consoleWarn, more = ''): void {
  warn(`${nameOptions(['middleware'])} ${CREATE_SERVER_ONLY} check that it is in ${entry}, then remove it from zero({ … }).${more}`)
}

/** `createServer`'s check: does its entry have the middleware of `zero({ … })`? */
export function checkMiddleware(code: ConfigCode, own: { config?: ZeroConfig | undefined; middleware?: Middleware[] | undefined }): void {
  const verdict = judgeConfigCode(code, {
    middleware: kindOf(own.middleware),
    configMiddleware: kindOf(own.config?.middleware),
    isr: 'unknown',
  })
  reportConfigCode(verdict, 'createServer', code.entry)
  if (verdict.elsewhere) warnMiddlewareElsewhere(code.entry)
}

/** Only `createISRHandler` has this text in a server bundle; `entry-source.ts` looks for it there. */
export const ISR_HANDLER_ONLY = 'The server starts without it, because zero cannot see whether this cache holds pages of the app.'

/** An ISR cache's check: does it have the functions of `zero({ isr })`? */
export function checkCacheOptions(code: ConfigCode, own: ZeroConfig['isr'], place: 'createServer' | 'createISRHandler', goesOn?: GoesOn): void {
  const isr = Object.entries(own ?? {}).flatMap(([name, value]) => (value === undefined ? [] : [name]))
  reportConfigCode(judgeConfigCode(code, { middleware: 'unknown', configMiddleware: 'unknown', isr }), place, code.entry, goesOn)
}
