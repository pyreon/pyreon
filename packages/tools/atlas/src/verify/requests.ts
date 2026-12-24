/**
 * Which requests may leave while Atlas verifies a component: the one rule, for
 * `atlas scan` (`./request-guard`) and `atlas verify-browser`
 * (`../verify-browser/request-guard`).
 *
 * Verifying mounts every component and presses its buttons. Nobody asked for
 * the payment, the deletion or the sign-up mail behind them, so requests are
 * closed: those to other origins with any method, and those to the
 * workbench's own origin with any method but GET and HEAD (a dev server often
 * proxies `/api` to a real backend). A closed request fails the way a lost
 * connection does, so the component shows its failure state and never hangs.
 *
 * Pure: no Node and no DOM, so both halves can import it.
 */
import { finding, type VerifyCheck } from '../core'

/**
 * What a project opens: `true` for every request, or a list of origins
 * (`'https://api.example.com'`; `'self'` is the workbench's own origin). An
 * allowed origin is open for every method and for WebSockets.
 */
export type AllowRequests = boolean | readonly string[]

export interface RequestRule {
  /** `true`: every request. A list: these origins, with any method. */
  open: true | readonly string[]
  /** The workbench's own origin, open for reads. Absent in a scan, which runs no server. */
  own?: string
  /** Asked first, once per request: see `ChooseAnswer`. */
  choose?: ChooseAnswer | undefined
}

/**
 * What becomes of a request:
 *
 * - `open`: it goes out.
 * - `closed`: it fails like a lost connection, and a finding reports it.
 * - `failed`: the same failure, asked for by a check, so nobody reports it.
 * - `held`: it is never answered. A promise stays pending, a socket silent.
 */
export type RequestAnswer = 'open' | 'closed' | 'failed' | 'held'

/**
 * Lets a check put a component into a state (still loading, failed), request by
 * request. `undefined` leaves the request to the rule. It cannot answer `open`:
 * only the project's setting opens anything.
 */
export type ChooseAnswer = (request: {
  method: string
  url: string
}) => Exclude<RequestAnswer, 'open'> | undefined

/** The one place that chooses. The two halves only carry the answer out. */
export function answerTo(rule: RequestRule, method: string, url: string): RequestAnswer {
  return rule.choose?.({ method, url }) ?? (requestIsOpen(rule, method, url) ? 'open' : 'closed')
}

/** A WebSocket origin counts as the HTTP origin it is served from. */
export function httpOrigin(url: string): string {
  return new URL(url.replace(/^ws/i, 'http')).origin
}

export function requestRule(allow: AllowRequests | undefined, own?: string): RequestRule {
  if (allow === true) return { open: true }
  const self = own === undefined ? [] : [own]
  const open = (allow || []).flatMap((entry) => (entry === 'self' ? self : [httpOrigin(entry)]))

  return own === undefined ? { open } : { open, own }
}

/**
 * May this request go out? `method` is as in `SeenRequest`.
 *
 * SELF-CONTAINED on purpose: `verify-browser` also runs this function inside
 * the page, from its source text, so it must not use anything outside its body.
 */
export function requestIsOpen(rule: RequestRule, method: string, url: string): boolean {
  if (rule.open === true) return true
  const target = new URL(url)
  // These never reach a server.
  if (target.protocol === 'data:' || target.protocol === 'blob:' || target.protocol === 'file:') {
    return true
  }
  const origin = target.origin.replace(/^ws/, 'http')
  if (rule.open.includes(origin)) return true

  return origin === rule.own && (method === 'GET' || method === 'HEAD')
}

/** What `fetch(input, init)` asks for. SELF-CONTAINED, for the same reason as `requestIsOpen`. */
export function fetchTarget(
  input: RequestInfo | URL,
  init?: RequestInit,
): { method: string; url: string } {
  const request = typeof input === 'object' && 'url' in input ? input : undefined
  const method = init?.method ?? request?.method ?? 'GET'
  return { method: method.toUpperCase(), url: request ? request.url : String(input) }
}

/**
 * A request as the guard remembers it. Never its body, headers, query string or
 * user info: those carry secrets, and the catalog is committed.
 */
export interface SeenRequest {
  /** The HTTP method, `'WebSocket'`, or `'CONNECT'` for a connection of which only the host is known. */
  method: string
  /** Origin and path. On the origin `own` only the path: its port differs from run to run. */
  address: string
  answer: RequestAnswer
}

/** A component that polls new addresses must not grow its list for as long as the process lives. */
const SEEN_LIMIT = 100

/** Any other address may lead to one: Bun's `fetch` also sends to `s3:`. */
export function reachesNoServer({ protocol }: URL): boolean {
  return protocol === 'data:' || protocol === 'blob:' || protocol === 'file:'
}

/** `SeenRequest.address` of `url`. */
export function requestAddress(url: URL, own?: string): string {
  return `${httpOrigin(url.href) === own ? '' : `${url.protocol}//${url.host}`}${url.pathname}`
}

/** Remember a request and its answer, once: how often a component asks depends on timing. */
export function noteRequest(
  seen: SeenRequest[],
  method: string,
  url: URL,
  answer: RequestAnswer,
  own?: string,
): void {
  // Where no server is reached, the "path" can be the content (`data:`).
  if (reachesNoServer(url) || seen.length >= SEEN_LIMIT) return
  const address = requestAddress(url, own)
  if (
    seen.some((one) => one.method === method && one.address === address && one.answer === answer)
  ) {
    return
  }
  seen.push({ method, address, answer })
}

/** How a machine that reaches the network through a proxy says so. */
export function environmentProxies(env: Readonly<Record<string, string | undefined>>): URL[] {
  return ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY']
    .flatMap((name) => [env[name], env[name.toLowerCase()]])
    .filter((value): value is string => value !== undefined && value !== '')
    .map((value) => (value.includes('://') ? value : `http://${value}`))
    .filter((value) => URL.canParse(value))
    .map((value) => new URL(value))
}

/**
 * The message a closed `fetch` rejects with. It names no URL, because a
 * component may render it: the workbench's port would then change the snapshot.
 */
export function closedMessage(loadingConfig = false): string {
  return (
    '[Pyreon Atlas] This request was not sent: Atlas closes requests while it verifies components. ' +
    (loadingConfig
      ? 'Allow its origin with `--allow-requests <origin>`: atlas.config.ts is still loading, so its `allowRequests` does not count yet.'
      : 'Answer it with a mock, or allow its origin with `allowRequests` in atlas.config.ts.')
  )
}

const SUPPRESSED = 'not sent while verifying, the component saw a lost connection: '

const FIX =
  'Answer the request with a mock (for example in the `wrapper`), or allow its origin: ' +
  '`allowRequests: ["https://api.example.com"]` in atlas.config.ts, or `--allow-requests <origin>`.'

/** Sorted, because requests sent together arrive in any order and the catalog is committed. */
function listClosed(seen: readonly SeenRequest[]): string[] {
  const closed = seen.filter(({ answer }) => answer === 'closed')
  return [...new Set(closed.map(({ method, address }) => `${method} ${address}`))].sort()
}

/** Report the closed requests of a scenario, without changing the check's status. */
export function withSuppressedRequests(
  check: VerifyCheck,
  seen: readonly SeenRequest[],
): VerifyCheck {
  const closed = listClosed(seen)
  if (closed.length === 0) return check
  const found = finding('requests-suppressed', `${SUPPRESSED}${closed.join(', ')}`, FIX)

  return { ...check, findings: [...(check.findings ?? []), found] }
}

/** One closed request, and who tried to send it. */
export interface SuppressedRequest {
  /** `POST https://api.example.com/pay` */
  request: string
  /** Empty when it was only sent while the project loaded, before any scenario. */
  scenarios: readonly string[]
  /** Asked for while `atlas.config.ts` loaded, before its own `allowRequests` was known. */
  byConfig?: true
}

/** Every `requests-suppressed` finding of a run, by request, for its summary. */
export function suppressedRequestsOf(
  scenarios: readonly { id: string; checks: readonly VerifyCheck[] }[],
  whileLoading: readonly SeenRequest[],
  byConfig: readonly SeenRequest[] = [],
): { suppressedRequests?: SuppressedRequest[] } {
  const senders = new Map(listClosed(whileLoading).map((request) => [request, new Set<string>()]))
  for (const { id, checks } of scenarios) {
    for (const found of checks.flatMap((check) => check.findings ?? [])) {
      if (found.code !== 'requests-suppressed') continue
      // A path has no spaces, so the list splits where it was joined.
      for (const request of found.message.slice(SUPPRESSED.length).split(', ')) {
        senders.set(request, (senders.get(request) ?? new Set()).add(id))
      }
    }
  }
  const suppressedRequests: SuppressedRequest[] = [
    ...listClosed(byConfig).map((request) => ({ request, scenarios: [], byConfig: true as const })),
    ...[...senders]
      .map(([request, ids]) => ({ request, scenarios: [...ids].sort() }))
      .sort((a, b) => (a.request < b.request ? -1 : 1)),
  ]

  return suppressedRequests.length > 0 ? { suppressedRequests } : {}
}

/** The run's notice: what was closed, for whom, and how to change it. */
export function formatSuppressedRequests(closed: readonly SuppressedRequest[]): string[] {
  const lines = [
    'atlas: these requests were closed while verifying — not sent, the components saw a lost connection:',
  ]
  for (const one of closed) lines.push(`  ${one.request}`, `    ${senderOf(one)}`)

  return [...lines, `  ${FIX}`]
}

function senderOf({ scenarios, byConfig }: SuppressedRequest): string {
  if (byConfig) return 'while atlas.config.ts loaded: only `--allow-requests <origin>` opens it there'
  if (scenarios.length === 0) return 'while the project loaded'
  const more = scenarios.length > 3 ? ` +${scenarios.length - 3} more` : ''

  return `in ${scenarios.slice(0, 3).join(', ')}${more}`
}

/** An error a component left unhandled after a request was closed: a consequence of it, or a bug. */
export interface UnhandledError {
  /** Not under Bun, which does not say whose error it is. */
  scenario?: string
  /** Its stack, and those of the errors that caused it. */
  error: string
}

export function formatUnhandledError({ scenario, error }: UnhandledError): string {
  const where = scenario === undefined ? '' : `, in ${scenario}`

  return `atlas: a component left this error unhandled after a request was closed${where}:\n${error}\n`
}

/** What to do about a module that waits for a closed request while it loads. */
export function loadRequestFix(request: string): string {
  const origin = /https?:\/\/[^/]+/.exec(request)?.[0] ?? 'https://api.example.com'

  return (
    `Allow its origin: \`allowRequests: ["${origin}"]\` in atlas.config.ts, or \`--allow-requests ${origin}\`. ` +
    'Or ask for it in the component instead of at the top of its module.'
  )
}

/** Shape-check the setting. Returns a reason, or undefined when it is fine. */
export function validateAllowRequests(value: unknown): string | undefined {
  if (typeof value === 'boolean') return undefined
  if (!Array.isArray(value)) {
    return 'must be `true` or an array of origins (`["https://api.example.com"]`)'
  }
  for (const entry of value as unknown[]) {
    if (entry === 'self') continue
    if (typeof entry !== 'string' || !isOrigin(entry)) {
      return `${JSON.stringify(entry)} is not an origin — write scheme and host only, like "https://api.example.com"`
    }
  }

  return undefined
}

/**
 * Exactly an origin: a path would read as "only this path" and allow the whole
 * host, and a `*` would look like a wildcard and match nothing.
 */
function isOrigin(entry: string): boolean {
  if (!/^(https?|wss?):\/\/[^/?#@*]+\/?$/i.test(entry)) return false
  try {
    return new URL(entry).host !== ''
  } catch {
    return false
  }
}
