import { ALL_ENCODINGS } from './compression-engine'
import { validateIsrConfig } from './isr-config'
import { globSegments, namesEveryPage } from './route-globs'
import { isRoutePath } from './route-path'
import { ruleProblems } from './rule-conflicts'
import { keyProblems } from './rule-keys'
import { resolveSecurity } from './security-headers'
import type { ISRConfig, ZeroConfig } from './types'

type UserKeys = keyof Omit<ZeroConfig, '_autoMode'>

/**
 * Every key `zero({...})` accepts. `satisfies` makes this TOTAL over the
 * config type: adding a field to `ZeroConfig` without listing it here (or
 * listing a key that does not exist) is a type error, so the runtime check
 * can never drift from the type.
 */
const ZERO_CONFIG_KEYS = {
  mode: true,
  typedRoutes: true,
  entryClient: true,
  ssr: true,
  buildSummary: true,
  perfAdvisor: true,
  env: true,
  routeRules: true,
  security: true,
  compression: true,
  serverIslands: true,
  users: true,
  ssg: true,
  isr: true,
  adapter: true,
  base: true,
  i18n: true,
  middleware: true,
  port: true,
  image: true,
  font: true,
  seo: true,
  favicon: true,
  colorMode: true,
  og: true,
  ai: true,
  routeOg: true,
  pwa: true,
} as const satisfies Record<UserKeys, true>

const MODES = ['ssr', 'ssg', 'spa', 'isr', 'auto'] as const

// A record, so an adapter name added to the type and not here is a type error.
const ADAPTERS = Object.keys({
  node: true,
  bun: true,
  static: true,
  vercel: true,
  cloudflare: true,
  netlify: true,
  deno: true,
} satisfies Record<Extract<ZeroConfig['adapter'], string>, true>)

const SSR_MODES = ['string', 'stream'] as const

/** Levenshtein distance, bounded to short identifiers (config keys). */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }

  return prev[b.length]!
}

/** Closest candidate within an edit distance that reads as a typo. */
export function didYouMean(input: string, candidates: readonly string[]): string | undefined {
  const lower = input.toLowerCase()
  let best: string | undefined
  let bestScore = Number.POSITIVE_INFINITY
  for (const c of candidates) {
    const score = c.toLowerCase() === lower ? 0 : distance(lower, c.toLowerCase())
    if (score < bestScore) {
      bestScore = score
      best = c
    }
  }

  return bestScore <= Math.max(2, Math.floor(input.length / 3)) ? best : undefined
}

function hint(input: string, candidates: readonly string[]): string {
  const guess = didYouMean(input, candidates)
  return guess ? ` Did you mean "${guess}"?` : ''
}

function checkEnum(
  field: string,
  value: unknown,
  allowed: readonly string[],
  problems: string[],
): void {
  if (value === undefined) return
  if (typeof value !== 'string' || !allowed.includes(value)) {
    problems.push(
      `\`${field}\` must be one of ${allowed.map((a) => `'${a}'`).join(' | ')} — got ${JSON.stringify(value)}.${
        typeof value === 'string' ? hint(value, allowed) : ''
      }`,
    )
  }
}

function checkCompression(value: unknown, problems: string[]): void {
  if (value === undefined || value === false) return
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`\`compression\` must be \`false\` or an object — got ${JSON.stringify(value)}.`)

    return
  }
  const { threshold, encodings, filter } = value as Record<string, unknown>
  if (threshold !== undefined && (typeof threshold !== 'number' || !(threshold >= 0))) {
    problems.push(`\`compression.threshold\` must be a number of bytes — got ${JSON.stringify(threshold)}.`)
  }
  if (encodings !== undefined) {
    if (!Array.isArray(encodings)) problems.push(`\`compression.encodings\` must be a list — got ${JSON.stringify(encodings)}.`)
    else for (const encoding of encodings) checkEnum('compression.encodings', encoding, ALL_ENCODINGS, problems)
  }
  if (filter !== undefined) {
    problems.push(
      '`compression.filter` is code, so it cannot reach the server through zero({}). Pass it in src/entry-server.ts: ' +
        'createServer({ config: { compression: { filter } } }).',
    )
  }
}

function checkWithoutMiddleware(ssg: unknown, problems: string[]): void {
  const value = (ssg as Record<string, unknown> | null | undefined)?.withoutMiddleware
  if (value === undefined) return
  if (!Array.isArray(value) || value.some((pattern) => typeof pattern !== 'string' || !pattern.startsWith('/'))) {
    problems.push(`\`ssg.withoutMiddleware\` must be a list of path patterns such as ['/docs/**'] — got ${JSON.stringify(value)}.`)
  } else if (value.some((pattern: string) => namesEveryPage(pattern) || (pattern !== '/' && globSegments(pattern).length === 0))) {
    problems.push("`ssg.withoutMiddleware` names the pages one by one or by their folder ('/docs/**'), so that the build asks again for a page that comes later. It does not take a pattern for every page, such as '/**'.")
  } else {
    problems.push(...value.flatMap((pattern: string) => keyProblems('ssg.withoutMiddleware', pattern)))
  }
}

/**
 * Validate the object passed to `zero({...})`. An unknown key is a typo that
 * would otherwise be silently ignored (the setting just never takes effect),
 * and a bad enum value reaches deep into the build before failing, if it
 * fails at all. Both throw ONE `[Pyreon]` error listing every problem.
 */
export function validateZeroConfig(input: unknown): void {
  if (input === undefined) return
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`[Pyreon] zero() expects a config object — got ${input === null ? 'null' : typeof input}.`)
  }
  const cfg = input as Record<string, unknown>
  const problems: string[] = []
  const known = Object.keys(ZERO_CONFIG_KEYS)
  for (const key of Object.keys(cfg)) {
    if (key === '_autoMode') continue
    if (!(key in ZERO_CONFIG_KEYS)) {
      problems.push(`unknown option \`${key}\`.${hint(key, known)}`)
    }
  }
  checkEnum('mode', cfg.mode, MODES, problems)
  if (typeof cfg.adapter === 'string') checkEnum('adapter', cfg.adapter, ADAPTERS, problems)
  else if (cfg.adapter !== undefined && (cfg.adapter === null || typeof cfg.adapter !== 'object')) {
    problems.push(`\`adapter\` must be an adapter name or an Adapter object — got ${JSON.stringify(cfg.adapter)}.`)
  }
  const ssr = cfg.ssr
  if (ssr !== undefined && ssr !== null && typeof ssr === 'object') {
    checkEnum('ssr.mode', (ssr as Record<string, unknown>).mode, SSR_MODES, problems)
  }
  if (cfg.base !== undefined && typeof cfg.base !== 'string') {
    problems.push(`\`base\` must be a string (e.g. "/docs/") — got ${JSON.stringify(cfg.base)}.`)
  } else if (typeof cfg.base === 'string' && !isRoutePath(cfg.base)) {
    // `zero({ base })` is the ROUTE base: where pages live, so a path on this
    // origin. A CDN URL or a relative `./` here became the router base
    // (`/https://cdn…/about`, `/.`), and `docs/` never matched a request path.
    problems.push(
      `\`base\` must be a root-relative path such as "/docs/" (no \`//host\`, \`/\\\`, query, fragment, whitespace or \`..\`) — got ${JSON.stringify(cfg.base)}. ` +
        (cfg.base === '' ? 'An unset base is `undefined` (pass `process.env.BASE` as is, not `?? ""`). ' : '') +
        'It is where your pages live. For assets on a CDN or a relative asset base, set `base` in vite.config.ts (or `vite build --base`) instead and leave zero({ base }) unset — see https://pyreon.dev/docs/zero#base-path.',
    )
  }
  if (
    cfg.port !== undefined &&
    (typeof cfg.port !== 'number' || !Number.isInteger(cfg.port) || cfg.port < 0 || cfg.port > 65535)
  ) {
    problems.push(`\`port\` must be an integer 0–65535 — got ${JSON.stringify(cfg.port)}.`)
  }
  if (cfg.isr !== undefined) {
    try {
      validateIsrConfig(cfg.isr as Partial<ISRConfig>)
    } catch (err) {
      problems.push((err as Error).message.replace('[Pyreon] Invalid isr config: ', '`isr`: '))
    }
  }
  try {
    problems.push(...ruleProblems((cfg as ZeroConfig).routeRules))
    resolveSecurity(cfg as ZeroConfig)
  } catch (err) {
    problems.push((err as Error).message.replace('[Pyreon] ', ''))
  }
  checkCompression(cfg.compression, problems)
  checkWithoutMiddleware(cfg.ssg, problems)
  if (problems.length > 0) {
    throw new Error(
      `[Pyreon] Invalid zero() config:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    )
  }
}
