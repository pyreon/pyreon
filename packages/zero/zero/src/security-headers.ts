/**
 * The security headers zero sends by default, and the ONE place that decides
 * their values: `zero({ security })` plus `routeRules[glob].frame`.
 *
 * Three consumers read the same resolved {@link SecurityPlan}, so an app gets
 * the same headers whoever answers:
 *
 * - `createRequestPipeline` (production and `zero dev`): every answer the
 *   server gives, through a response hook ({@link withSecurityHeaders});
 * - the node, bun and deno runners: the answers they build themselves, static
 *   files and errors (`adapters/security-runtime.ts`);
 * - the deploy adapters: the files a CDN serves without the function
 *   (`adapters/host-headers.ts`).
 *
 * A header the answer (or the host's own config file) already sets always wins.
 *
 * Framing is one decision written as two headers. `frame` owns both
 * `X-Frame-Options` and CSP `frame-ancestors`; neither can be set through
 * `headers` or `csp`, so they cannot disagree.
 */
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _canCopyResponse, _canonicalPathname, _copyResponse } from '@pyreon/server/internal'
import { _markConfigOwned, _takeOver } from './config-owned'
import type { CspDirectives } from './csp-header'
import { assertCspDirective, buildCspHeader } from './csp-header'
import { onResponse } from './response-hooks'
import { matchesServedPath, rulesWithKey } from './route-globs'
import type { RouteRules } from './route-modes'
import type { HeaderOnlyMiddleware } from './shared-cache-gate'
import { _headerOnly } from './shared-cache-gate'

// ─── Config ─────────────────────────────────────────────────────────────────

/**
 * Who may show a page in a frame:
 *
 * - `'deny'` (the default): nobody. `X-Frame-Options: DENY` and
 *   `frame-ancestors 'none'`.
 * - `'same-origin'`: your own pages. `SAMEORIGIN` and `frame-ancestors 'self'`.
 * - a list of origins (`["'self'", 'https://partner.example']`):
 *   `frame-ancestors` with that list. `X-Frame-Options` cannot name an origin,
 *   so it is not sent.
 * - `false`: everybody. Neither header is sent.
 */
export type FramePolicy = false | 'deny' | 'same-origin' | readonly string[]

/** The headers `security.headers` can override (a string) or remove (`false`). */
export type SecurityHeaderName =
  | 'X-Content-Type-Options'
  | 'Referrer-Policy'
  | 'Permissions-Policy'
  | 'Cross-Origin-Opener-Policy'
  | 'Cross-Origin-Embedder-Policy'
  | 'Cross-Origin-Resource-Policy'

/** CSP directives of `security.csp`; `false` removes a baseline directive. */
export type SecurityCspDirectives = {
  [K in Exclude<keyof CspDirectives, 'frameAncestors'>]?: CspDirectives[K] | false
}

export interface SecurityCspConfig {
  /**
   * Merged over the baseline, directive by directive: naming `formAction`
   * replaces the baseline's `form-action` and keeps the rest.
   * `frame-ancestors` is not here, `frame` owns it. A per-request nonce is not
   * either, because this policy also goes on static files: use
   * `cspMiddleware` (`@pyreon/zero/csp`) for a nonce on server-rendered pages.
   */
  directives: SecurityCspDirectives
  /** Send it as `Content-Security-Policy-Report-Only`. `frame` stays enforced. Default `false`. */
  reportOnly?: boolean
}

export interface HstsConfig {
  /** Seconds the browser remembers to use https only. Default `31536000` (one year). */
  maxAge?: number
  /** Also pin every subdomain, hosts zero does not serve included. Default `false`. */
  includeSubDomains?: boolean
  /** Ask browsers to preload the host. Hard to undo. Default `false`. */
  preload?: boolean
}

export interface SecurityConfig {
  /**
   * Who may show the app's pages in a frame. Default `'deny'`. Override it for
   * some routes only with `routeRules: { '/embed/**': { frame: … } }`.
   */
  frame?: FramePolicy
  /**
   * `'baseline'` (the default): `object-src 'none'`, `base-uri 'self'` and
   * `form-action 'self'`. It restricts no script and no style. `false` sends
   * no directive but `frame`'s.
   */
  csp?: false | 'baseline' | SecurityCspConfig
  /**
   * `Strict-Transport-Security`, on answers to an https request in production
   * only, never for localhost, an IP address, `*.local` or `*.test`. A static
   * file a CDN serves without the server does not carry it, because a host's
   * header file cannot tell https from http.
   */
  hsts?: false | HstsConfig
  /** Override (a string) or remove (`false`) one of the plain headers; `false` for the whole group removes all of them. */
  headers?: false | Partial<Record<SecurityHeaderName, string | false>>
}

const DEFAULT_HEADERS: Readonly<Partial<Record<SecurityHeaderName, string>>> = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // The app's own pages may ask; a page of another origin in a frame may not, unless the app lists it.
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
  // `Cross-Origin-Opener-Policy` is a setting only: with it, a sign-in popup that returns
  // to a page of the app has no `window.opener` there, and the sign-in never finishes.
})

/** `satisfies` keeps this total over the type: a name added there must be added here. */
const HEADER_NAMES = {
  'X-Content-Type-Options': true,
  'Referrer-Policy': true,
  'Permissions-Policy': true,
  'Cross-Origin-Opener-Policy': true,
  'Cross-Origin-Embedder-Policy': true,
  'Cross-Origin-Resource-Policy': true,
} as const satisfies Record<SecurityHeaderName, true>

/** Headers another key of `security` owns, and which one. */
const OWNED_ELSEWHERE: Readonly<Record<string, string>> = {
  'x-frame-options': '`security.frame`, which writes it together with CSP `frame-ancestors`',
  'content-security-policy': '`security.csp`',
  'content-security-policy-report-only': '`security.csp` with `reportOnly: true`',
  'strict-transport-security': '`security.hsts`',
}

const BASELINE_CSP: SecurityCspDirectives = Object.freeze({
  objectSrc: ["'none'"],
  formAction: ["'self'"],
  baseUri: ["'self'"],
})

const DEFAULT_HSTS_MAX_AGE = 31_536_000

/** Hosts that are never pinned to https: local names, IP literals, and the names reserved for local use. */
export const LOCAL_HOST: RegExp = /^(?:localhost|[\d.]+|\[.*\]|.*\.(?:localhost|local|test))\.?$/i

// ─── The plan ───────────────────────────────────────────────────────────────

/** The headers of one frame policy. `null`: not sent. */
export interface FrameHeaders {
  /** `X-Frame-Options`. */
  xfo: string | null
  /** The value of `frame-ancestors`. */
  ancestors: string | null
}

export interface SecurityPlan {
  /** Sent on every path. */
  common: readonly (readonly [name: string, value: string])[]
  /** The enforced policy without `frame-ancestors` (`''`: none). */
  csp: string
  /** The report-only policy (`''`: none). */
  cspReportOnly: string
  frame: FrameHeaders
  /** `routeRules` with a `frame`, most specific first. */
  rules: readonly { glob: string; frame: FrameHeaders }[]
  /** `Strict-Transport-Security` (`null`: not sent). */
  hsts: string | null
  /** The route base without its trailing slash (`''` at the root). */
  base: string
  /** `base` as {@link readablePath} writes a request's path. */
  readableBase: string
}

/** The part of `ZeroConfig` the plan is made from. */
export interface SecurityInput {
  security?: false | SecurityConfig | undefined
  routeRules?: RouteRules | undefined
  base?: string | undefined
}

/**
 * Resolve the config into the headers to send, or `null` for
 * `security: false`. Throws one `[Pyreon]` error for a value that cannot be
 * sent or belongs to another key.
 */
export function resolveSecurity(input: SecurityInput): SecurityPlan | null {
  const rules = rulesWithKey(input.routeRules, 'frame')
  if (input.security === false) {
    if (rules.length > 0) {
      fail(`routeRules[${JSON.stringify(rules[0]!.glob)}].frame has no effect with \`security: false\`. Remove one of them.`)
    }

    return null
  }
  const config = input.security ?? {}
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    fail(`\`security\` must be \`false\` or an object, got ${JSON.stringify(config)}.`)
  }
  let base = input.base && input.base !== '/' ? input.base : ''
  while (base.endsWith('/')) base = base.slice(0, -1)

  return {
    common: resolveHeaders(config.headers),
    ...resolveCsp(config.csp),
    frame: resolveFrame(config.frame ?? 'deny', 'security.frame'),
    rules: rules.map(({ glob, value }) => ({
      glob,
      frame: resolveFrame(value, `routeRules[${JSON.stringify(glob)}].frame`),
    })),
    hsts: resolveHsts(config.hsts),
    base,
    readableBase: readablePath(base),
  }
}

function fail(message: string): never {
  throw new Error(`[Pyreon] ${message}`)
}

/** A header value goes into a response, a host's text file and generated code: one printable line. */
function assertHeaderValue(name: string, value: unknown): asserts value is string {
  // oxlint-disable-next-line no-control-regex
  if (typeof value !== 'string' || value.trim() === '' || /[\u0000-\u001F\u007F]|[^\u0000-\u00FF]/.test(value)) {
    fail(`${name} must be one non-empty line of text, got ${JSON.stringify(value)}.`)
  }
}

function resolveHeaders(headers: SecurityConfig['headers']): [string, string][] {
  if (headers === false) return []
  const merged = new Map<string, string>(Object.entries(DEFAULT_HEADERS))
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (!(name in HEADER_NAMES)) {
      const owner = OWNED_ELSEWHERE[name.toLowerCase()]
      fail(
        owner
          ? `\`security.headers\` cannot set ${name}: it belongs to ${owner}.`
          : `\`security.headers\` does not know ${JSON.stringify(name)}. It accepts ${Object.keys(HEADER_NAMES).join(', ')}.`,
      )
    }
    if (value === undefined) continue
    if (value === false) merged.delete(name)
    else {
      assertHeaderValue(`security.headers[${JSON.stringify(name)}]`, value)
      merged.set(name, value)
    }
  }

  return [...merged]
}

function resolveCsp(csp: SecurityConfig['csp']): { csp: string; cspReportOnly: string } {
  if (csp === false) return { csp: '', cspReportOnly: '' }
  if (csp === undefined || csp === 'baseline') return { csp: cspText(BASELINE_CSP), cspReportOnly: '' }
  if (csp === null || typeof csp !== 'object' || typeof csp.directives !== 'object' || csp.directives === null) {
    fail(`\`security.csp\` must be \`false\`, 'baseline' or { directives }, got ${JSON.stringify(csp)}.`)
  }
  const text = cspText({ ...BASELINE_CSP, ...csp.directives })

  return csp.reportOnly === true ? { csp: '', cspReportOnly: text } : { csp: text, cspReportOnly: '' }
}

function cspText(directives: SecurityCspDirectives): string {
  const kept: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(directives)) {
    if (name === 'frameAncestors') {
      fail('`security.csp` cannot set `frameAncestors`: it belongs to `security.frame`, which writes X-Frame-Options with it.')
    }
    assertCspDirective(name, '`security.csp.directives`')
    if (value === undefined || value === false) continue
    for (const part of Array.isArray(value) ? value : [value]) {
      if (typeof part === 'boolean') continue
      assertHeaderValue(`security.csp.directives.${name}`, part)
      if (/[;,]/.test(part)) fail(`security.csp.directives.${name} has a source with \`;\` or \`,\`: ${JSON.stringify(part)}.`)
      if (part === "'nonce'" || part.startsWith("'nonce-")) {
        fail(
          `security.csp.directives.${name} asks for a nonce. This policy also goes on prerendered and static files, where a ` +
            'nonce would be the same for every visitor. Use cspMiddleware from @pyreon/zero/csp for server-rendered pages.',
        )
      }
    }
    kept[name] = value
  }

  return buildCspHeader(kept as CspDirectives)
}

function resolveFrame(frame: unknown, where: string): FrameHeaders {
  if (frame === false) return { xfo: null, ancestors: null }
  if (frame === 'deny') return { xfo: 'DENY', ancestors: "'none'" }
  if (frame === 'same-origin') return { xfo: 'SAMEORIGIN', ancestors: "'self'" }
  if (!Array.isArray(frame) || frame.length === 0) {
    fail(`\`${where}\` must be 'deny', 'same-origin', false or a non-empty list of origins, got ${JSON.stringify(frame)}.`)
  }
  for (const origin of frame) {
    if (typeof origin !== 'string' || !(origin === "'self'" || /^[^\s;,'"]+$/.test(origin))) {
      fail(`\`${where}\` lists ${JSON.stringify(origin)}. Each entry is an origin ('https://partner.example') or "'self'".`)
    }
  }

  return { xfo: null, ancestors: frame.join(' ') }
}

function resolveHsts(hsts: SecurityConfig['hsts']): string | null {
  if (hsts === false) return null
  const maxAge = hsts?.maxAge ?? DEFAULT_HSTS_MAX_AGE
  if (!Number.isInteger(maxAge) || maxAge < 0) {
    fail(`\`security.hsts.maxAge\` must be a whole number of seconds, got ${JSON.stringify(maxAge)}.`)
  }

  return `max-age=${maxAge}${hsts?.includeSubDomains === true ? '; includeSubDomains' : ''}${hsts?.preload === true ? '; preload' : ''}`
}

// ─── Headers of one answer ──────────────────────────────────────────────────

/** The frame policy of a base-stripped path, written as the globs are. */
export function frameOf(plan: SecurityPlan, path: string): FrameHeaders {
  return plan.rules.find((rule) => matchesServedPath(rule.glob, path))?.frame ?? plan.frame
}

/**
 * `pathname` as a person writes it in a glob: the canonical path, each segment
 * decoded. One that does not decode stays as it is, as the router leaves it. An
 * encoded `/` stays encoded: it is no segment boundary.
 */
function readablePath(pathname: string): string {
  if (!pathname.includes('%')) return _canonicalPathname(pathname)

  return _canonicalPathname(pathname)
    .split('/')
    .map((segment) => {
      try {
        return decodeURIComponent(segment.replaceAll('%2F', '%252F'))
      } catch {
        return segment
      }
    })
    .join('/')
}

/** How much a policy forbids. */
export function frameStrictness(frame: FrameHeaders): number {
  if (frame.xfo === 'DENY') return 3
  if (frame.xfo !== null) return 2

  return frame.ancestors === null ? 0 : 1
}

/**
 * The frame policy of a request's path. The route base is removed when it is
 * there: a page answers with and without it (a proxy may have removed it).
 *
 * `%2F` has two readings: text inside a segment for most routes, a `/` for a
 * catch-all param and for the runners' static files. The stricter policy of the
 * two applies.
 */
export function frameAt(plan: SecurityPlan, pathname: string): FrameHeaders {
  if (plan.rules.length === 0) return plan.frame
  let path = readablePath(pathname)
  const base = plan.readableBase
  if (base !== '' && path === base) path = '/'
  else if (base !== '' && path.startsWith(`${base}/`)) path = path.slice(base.length)
  const frame = frameOf(plan, path)
  if (!path.includes('%2F')) return frame
  const split = frameOf(plan, path.replaceAll('%2F', '/'))

  return frameStrictness(split) > frameStrictness(frame) ? split : frame
}

/** The sources of `frame-ancestors` in a policy (or several, comma-joined); `null` when it has none. */
export function frameAncestorsIn(csp: string | null): string | null {
  const found = csp === null ? null : /(?:^|[;,])\s*frame-ancestors(?![\w-])([^;,]*)/i.exec(csp)

  return found === null ? null : (found[1] as string).trim().replace(/\s+/g, ' ')
}

/**
 * What to add to an answer that already has `own`, for one frame policy. The
 * answer's own headers win, and its framing decision wins whole: an answer
 * with its own `X-Frame-Options` gets no `frame-ancestors`, one whose own
 * policy has `frame-ancestors` gets no `X-Frame-Options`.
 */
export function missingHeaders(plan: SecurityPlan, frame: FrameHeaders, own: Headers): [string, string][] {
  const add = plan.common.filter(([name]) => !own.has(name)).map(([name, value]): [string, string] => [name, value])
  const ownCsp = own.get('content-security-policy')
  const framed = own.has('x-frame-options') || frameAncestorsIn(ownCsp) !== null
  const ancestors = framed || frame.ancestors === null ? '' : `frame-ancestors ${frame.ancestors}`
  if (!framed && frame.xfo !== null) add.push(['X-Frame-Options', frame.xfo])
  if (ownCsp === null) {
    const policy = [plan.csp, ancestors].filter(Boolean).join('; ')
    if (policy !== '') add.push(['Content-Security-Policy', policy])
  } else if (ancestors !== '' && frame.xfo === null) {
    // A list of origins has no X-Frame-Options form: a second policy beside the
    // app's own carries it (browsers enforce both).
    add.push(['Content-Security-Policy', `${ownCsp}, ${ancestors}`])
  }
  if (plan.cspReportOnly !== '' && !own.has('content-security-policy-report-only')) {
    add.push(['Content-Security-Policy-Report-Only', plan.cspReportOnly])
  }

  return add
}

/** HSTS goes on a production answer to an https request for a real host, nothing else. */
function sendsHsts(plan: SecurityPlan, url: URL): boolean {
  return (
    plan.hsts !== null &&
    process.env.NODE_ENV === 'production' &&
    url.protocol === 'https:' &&
    !LOCAL_HOST.test(url.hostname)
  )
}

/** What an answer to `url` misses, beside the headers it has (`own`). One pair per name. */
export function missingAt(plan: SecurityPlan, url: URL, own: Headers): [string, string][] {
  const add = missingHeaders(plan, frameAt(plan, url.pathname), own)
  if (sendsHsts(plan, url) && !own.has('strict-transport-security')) {
    add.push(['Strict-Transport-Security', plan.hsts as string])
  }

  return add
}

/** Add to `headers`, in place, what an answer to `url` misses. Returns whether anything changed. */
export function addSecurityHeaders(headers: Headers, plan: SecurityPlan, url: URL): boolean {
  const add = missingAt(plan, url, headers)
  for (const [name, value] of add) headers.set(name, value)

  return add.length > 0
}

/**
 * `response` with the headers it misses, as a copy: an app may answer every
 * request with one module-level `Response`, and what is added depends on the
 * path. A protocol switch and a network error pass through untouched.
 */
export function withSecurityHeaders(response: Response, plan: SecurityPlan, url: URL): Response {
  if (!_canCopyResponse(response)) return response
  const headers = new Headers(response.headers)

  return addSecurityHeaders(headers, plan, url) ? _copyResponse(response, headers) : response
}

/** Every header of a static file at `path` (base-stripped); no HSTS, a file has no scheme. */
export function staticSecurityHeaders(plan: SecurityPlan, frame: FrameHeaders): Record<string, string> {
  const pairs = missingHeaders(plan, frame, new Headers())

  return Object.fromEntries(pairs)
}

// ─── Middleware ─────────────────────────────────────────────────────────────

/**
 * The plan of each request, set by the pipeline's own step or by
 * {@link securityHeaders}; the last one set applies. On `globalThis`: `zero dev`
 * runs the pipeline in Vite's SSR graph and reads the plan outside it.
 */
function plans(): WeakMap<Request, SecurityPlan> {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, SecurityPlan> | undefined>

  return (g[Symbol.for('pyreon.zero.securityPlan')] ??= new WeakMap())
}

/**
 * Give the final answer to `ctx`'s request the headers of `plan`. A response
 * hook, not `ctx.headers`: it runs outside the ISR cache, so nothing it adds is
 * stored with a page, and it sees everything the app set.
 */
function usePlan(ctx: Pick<MiddlewareContext, 'req'>, plan: SecurityPlan): void {
  const map = plans()
  const hooked = map.has(ctx.req)
  map.set(ctx.req, plan)
  if (hooked) return
  onResponse(ctx, (response, request) =>
    withSecurityHeaders(response, map.get(ctx.req) as SecurityPlan, new URL(request.url)),
  )
}

/**
 * {@link missingAt} for `req`, whose answer is not a `Response` (the page
 * `zero dev` renders, Vite's own HTML).
 *
 * @internal
 */
export function _missingRequestHeaders(req: Request, own: Headers): [string, string][] {
  const plan = plans().get(req)

  return plan === undefined ? [] : missingAt(plan, new URL(req.url), own)
}

/** @internal The pipeline's own security step: `zero({ security })`. */
export function _createSecurityMiddleware(plan: SecurityPlan): Middleware {
  return (ctx) => {
    _markConfigOwned(ctx.req, 'security')
    usePlan(ctx, plan)
  }
}

/**
 * The security headers as a middleware, for a server that is not zero's: a
 * plain `createHandler` from `@pyreon/server`. Under `createServer` and
 * `zero dev` they are on by default and configured with `zero({ security })`,
 * so listing it there is an error in development.
 *
 * @example
 * createHandler({ App, routes, middleware: [securityHeaders({ frame: 'same-origin' })] })
 */
export function securityHeaders(config: SecurityConfig = {}): HeaderOnlyMiddleware {
  const plan = resolveSecurity({ security: config }) as SecurityPlan

  return _headerOnly((ctx) => {
    _takeOver(ctx.req, 'security', 'securityHeaders()')
    usePlan(ctx, plan)
  })
}
