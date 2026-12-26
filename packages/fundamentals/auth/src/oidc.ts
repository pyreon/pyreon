import { base64url, codeChallengeS256, generateCodeVerifier, randomToken } from './pkce'

export interface OidcMetadata {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri?: string
  userinfo_endpoint?: string
  end_session_endpoint?: string
  /** RFC 7009 token revocation. When advertised, `signOut()` revokes the session's tokens there. */
  revocation_endpoint?: string
  /** RFC 9207 — the AS advertises that it sends `iss` on the redirect. */
  authorization_response_iss_parameter_supported?: boolean
}

export interface ClientConfig {
  clientId: string
  redirectUri: string
  scope?: string
  /**
   * Extra authorization-request parameters — `prompt`, `login_hint`, `ui_locales`,
   * or a provider's own (Google issues a refresh token only with
   * `access_type: 'offline'`). Cannot override the parameters that carry the
   * flow's security (`state`, `nonce`, PKCE, `redirect_uri`, …): passing one throws.
   */
  authorizationParams?: Record<string, string>
}

/** The scope a sign-in requests when `ClientConfig.scope` is not set. */
export const DEFAULT_SCOPE = 'openid profile email'

/**
 * True when the sign-in is OpenID Connect and so must end with a verified ID token
 * (OIDC Core §3.1.3.3): the requested scope includes `openid` AND the provider publishes signing
 * keys (`jwks_uri`). Discovered metadata always has `jwks_uri` (`discover` refuses a document
 * without one), so the only providers without it are EXPLICIT metadata for plain OAuth 2.0
 * (`oauth2(…)`, `github`, `facebook`). Those, and a scope without `openid`, sign in without
 * identity — `claims` stays `null`. Decided from what the app configured, never from a response.
 */
export function requiresIdToken(meta: OidcMetadata, client: Pick<ClientConfig, 'scope'>): boolean {
  return Boolean(meta.jwks_uri) && (client.scope ?? DEFAULT_SCOPE).split(/\s+/).includes('openid')
}

const RESERVED_PARAMS = new Set([
  'response_type',
  // `form_post` would POST the code cross-site, which drops the SameSite=Lax binding cookie.
  'response_mode',
  'client_id',
  'redirect_uri',
  'scope',
  'state',
  'nonce',
  'code_challenge',
  'code_challenge_method',
])

/**
 * State that must survive the redirect round trip. It records WHO started the sign-in (issuer,
 * client, redirect URI) and in WHICH browser (`binding`), and the callback is checked against all
 * of them: a flow can only be completed by the same client, at the same redirect URI, in the same
 * browser. Persist it server-side (see `FlowStore`), never in `localStorage`.
 */
export interface PendingFlow {
  state: string
  nonce: string
  codeVerifier: string
  issuer: string
  clientId: string
  redirectUri: string
  /**
   * The browser binding the flow was started with: the value of the `createFlowBinding` cookie on
   * a server, or the tab's own value in a browser. A callback presented by another browser carries
   * another binding and is refused, which is what stops login CSRF (an attacker's own callback URL
   * completed in the victim's browser).
   */
  binding: string
  createdAt: number
}

/** Minimal fetch shape (also satisfied by `globalThis.fetch`). */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export class AuthError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(`[Pyreon] auth: ${message}`)
    this.name = 'AuthError'
    this.code = code
  }
}

/** How long one request to the identity provider may take by default, in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 30_000

/** The longest delay a timer supports (2^31 − 1 ms, about 24.8 days); runtimes clamp a longer one to 1 ms. */
export const MAX_TIMEOUT_MS = 2_147_483_647

/**
 * The deadline a `timeoutMs` option means, in milliseconds, or `null` for none. `undefined` is the
 * default (30 000 ms); `0`, `Infinity` and anything above `MAX_TIMEOUT_MS` mean no deadline (a
 * runtime would clamp a longer timer to 1 ms and fail every request at once). Anything else — a
 * negative number, `NaN`, a non-number — throws, instead of silently disabling the deadline.
 */
export function resolveTimeoutMs(value: unknown, option = 'timeoutMs'): number | null {
  if (value === undefined) return DEFAULT_TIMEOUT_MS
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
    throw new AuthError(
      'invalid_timeout',
      `${option} must be a number of milliseconds ≥ 0 (0 or Infinity for no deadline; omit it for the 30 000 ms default), got ${typeof value === 'number' ? String(value) : typeof value}`,
    )
  }
  if (value === 0 || value > MAX_TIMEOUT_MS) return null

  return value
}

/** Per-request options shared by every call to the identity provider. */
export interface RequestOptions {
  /**
   * How long the request may take, response body included, before it fails with `AuthError`
   * `timeout`. Default 30 000 ms. `0`, `Infinity` or a value above 2 147 483 647 (the largest
   * timer delay, about 24.8 days) disables the deadline; a negative number or `NaN` throws
   * `AuthError` `invalid_timeout`.
   */
  timeoutMs?: number | undefined
  /** Abort the request early; combined with the deadline. An abort fails with `network_error`. */
  signal?: AbortSignal | undefined
  /** Sends the request. Default: the global `fetch`. */
  fetch?: FetchLike | undefined
}

/**
 * The options of a call are ONE object. A function, a number or `null` in its place sets nothing (no
 * `fetch`, no lifetime), so it throws `invalid_option` instead of running with the defaults.
 */
export function optionsObject<T extends object>(opts: T, shape: string): T {
  if (typeof opts !== 'object' || opts === null) {
    throw new AuthError('invalid_option', `the options must be an object: ${shape}, got ${opts === null ? 'null' : typeof opts}`)
  }

  return opts
}

/**
 * One request and the read of its response, under ONE deadline. A transport failure (no network,
 * DNS, TLS, a refused redirect, the caller's abort) becomes `network_error` — the same code the
 * native transports report — instead of escaping as a raw TypeError that the state machine could
 * only call `unknown`. Passing the deadline fails it with `timeout`, even when `opts.fetch` ignores
 * the abort signal or the body stalls after the headers. The timer is cleared on every outcome.
 */
export async function request<T>(
  url: string,
  req: { init: RequestInit; read: (res: Response) => Promise<T> },
  opts: RequestOptions,
): Promise<T> {
  const endpoint = url.split('?')[0]
  const timeoutMs = resolveTimeoutMs(optionsObject(opts, '{ fetch, timeoutMs, signal }').timeoutMs)
  const send: FetchLike = opts.fetch ?? ((i, o) => fetch(i, o))
  const ctl = new AbortController()
  let failure: AuthError | undefined
  let rejectAborted: (e: AuthError) => void = () => {}
  const aborted = new Promise<never>((_, reject) => {
    rejectAborted = reject
  })
  const abort = (e: AuthError) => {
    if (failure) return
    failure = e
    rejectAborted(e)
    ctl.abort(e)
  }
  const caller = opts.signal
  const onCallerAbort = () => abort(new AuthError('network_error', `request to ${endpoint} was aborted`))
  let timer: ReturnType<typeof setTimeout> | undefined
  if (caller?.aborted) {
    onCallerAbort()
  } else {
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- an AbortSignal inside one request, not a DOM node in a component; removed in finally on every path
    caller?.addEventListener('abort', onCallerAbort, { once: true })
  }
  if (timeoutMs !== null) {
    timer = setTimeout(
      () =>
        abort(
          new AuthError(
            'timeout',
            `request to ${endpoint} did not complete within ${timeoutMs} ms — the provider is slow or unreachable; retry, or raise timeoutMs`,
          ),
        ),
      timeoutMs,
    )
  }
  const work = (async () => {
    let res: Response
    try {
      res = await send(url, { ...req.init, signal: ctl.signal })
    } catch {
      throw failure ?? new AuthError('network_error', `request to ${endpoint} failed`)
    }

    return req.read(res)
  })()
  // Whichever loses the race settles unobserved: never an unhandled rejection.
  work.catch(() => {})
  aborted.catch(() => {})
  try {
    return await Promise.race([work, aborted])
  } finally {
    clearTimeout(timer)
    caller?.removeEventListener('abort', onCallerAbort)
  }
}

const isLoopback = (u: URL) => u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'

/** https, or http on a loopback host (local development). One rule for every endpoint. */
export function assertHttps(url: string, what: string): URL {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new AuthError('invalid_url', `${what} is not a valid URL`)
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback(u))) {
    throw new AuthError('insecure_url', `${what} must be https (got ${u.protocol})`)
  }

  return u
}

/**
 * Fetch + validate OIDC discovery. The returned `issuer` MUST equal the URL it was
 * fetched from (OIDC Discovery §4.3) — otherwise a hostile document could redirect
 * the whole flow. Every advertised endpoint must also be https, and the document must publish
 * `jwks_uri` (`AuthError` `no_jwks` otherwise): discovery is OpenID Connect, so its sign-ins end
 * with a verified ID token. Configure a plain OAuth 2.0 provider with explicit metadata instead.
 */
export async function discover(issuer: string, opts: RequestOptions = {}): Promise<OidcMetadata> {
  const base = assertHttps(issuer, 'issuer')
  const url = `${base.origin}${base.pathname.replace(/\/$/, '')}/.well-known/openid-configuration`
  const init: RequestInit = { redirect: 'error', headers: { accept: 'application/json' } }
  const read = async (res: Response): Promise<OidcMetadata> => {
    if (!res.ok) throw new AuthError('discovery_failed', `discovery returned ${res.status}`)
    try {
      return (await res.json()) as OidcMetadata
    } catch {
      throw new AuthError('discovery_failed', 'discovery document is not JSON')
    }
  }
  const meta = await request(url, { init, read }, opts)
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new AuthError('discovery_failed', 'discovery document is not a JSON object')
  }
  if (meta.issuer !== issuer.replace(/\/$/, '') && meta.issuer !== issuer) {
    throw new AuthError('issuer_mismatch', `discovery issuer "${meta.issuer}" does not match "${issuer}"`)
  }
  if (typeof meta.authorization_endpoint !== 'string' || typeof meta.token_endpoint !== 'string') {
    throw new AuthError('discovery_failed', 'discovery document lacks authorization_endpoint / token_endpoint')
  }
  assertHttps(meta.authorization_endpoint, 'authorization_endpoint')
  assertHttps(meta.token_endpoint, 'token_endpoint')
  // A discovery document is OpenID Connect by definition, and OIDC Discovery §3 makes jwks_uri
  // REQUIRED: without it no ID token could be verified, and a sign-in would complete with no
  // identity and no nonce check. A plain OAuth 2.0 provider has no discovery document; it is
  // configured with explicit metadata instead, which is the only way to opt out of the ID token.
  if (typeof meta.jwks_uri !== 'string' || meta.jwks_uri === '') {
    throw new AuthError(
      'no_jwks',
      `discovery document for "${issuer}" has no jwks_uri, which OpenID Connect Discovery §3 requires. useOidc (and the iOS and Android containers) support OpenID Connect providers only; for a plain OAuth 2.0 provider use createAuth({ metadata: oauth2(issuer, authorizationEndpoint, tokenEndpoint) }) instead of issuer`,
    )
  }
  // Every endpoint must be https too. jwks_uri matters most: it is where the ID-token signing
  // keys come from.
  for (const k of ['jwks_uri', 'userinfo_endpoint', 'end_session_endpoint', 'revocation_endpoint'] as const) {
    const v = meta[k]
    if (v !== undefined) assertHttps(String(v), k)
  }

  return meta
}

/** Build the authorization redirect (code flow + S256 PKCE + state + nonce). */
export async function beginAuthorization(
  meta: OidcMetadata,
  client: ClientConfig,
  binding: string,
  opts: { now?: number | undefined } = {},
): Promise<{ url: string; flow: PendingFlow }> {
  const { now = Date.now() } = optionsObject(opts, '{ now }')
  if (redirectTarget(client.redirectUri) === null) {
    throw new AuthError('invalid_redirect_uri', redirectUriProblem(client.redirectUri))
  }
  if (!binding) {
    throw new AuthError('no_binding', 'a sign-in needs a browser binding — pass createFlowBinding(cookieHeader).value (server) or use useOidc')
  }
  const flow: PendingFlow = {
    state: randomToken(),
    nonce: randomToken(),
    codeVerifier: generateCodeVerifier(),
    issuer: meta.issuer,
    clientId: client.clientId,
    redirectUri: client.redirectUri,
    binding,
    createdAt: now,
  }
  // Checked at USE, not only in `discover`: metadata passed explicitly (`oauth2(…)`,
  // a hand-written object) never went through discovery, and the authorize URL
  // carries the PKCE challenge, state and nonce.
  const u = new URL(assertHttps(meta.authorization_endpoint, 'authorization_endpoint').href)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('client_id', client.clientId)
  u.searchParams.set('redirect_uri', client.redirectUri)
  u.searchParams.set('scope', client.scope ?? DEFAULT_SCOPE)
  u.searchParams.set('state', flow.state)
  u.searchParams.set('nonce', flow.nonce)
  u.searchParams.set('code_challenge', await codeChallengeS256(flow.codeVerifier))
  u.searchParams.set('code_challenge_method', 'S256')
  for (const [k, v] of Object.entries(client.authorizationParams ?? {})) {
    if (RESERVED_PARAMS.has(k)) {
      throw new AuthError('reserved_param', `authorizationParams cannot set "${k}" — it is managed by the flow`)
    }
    u.searchParams.set(k, v)
  }

  return { url: u.toString(), flow }
}

/** How long a pending flow stays valid (and how long a flow store needs to keep it). */
export const FLOW_TTL_MS = 10 * 60_000

/** Why a redirect URI cannot be matched safely, phrased as the fix. */
export function redirectUriProblem(uri: string): string {
  return `redirect URI ${JSON.stringify(uri)} cannot be matched safely on every target — write the host in punycode (xn--…), and use no percent-encoded dots (%2e), backslash, whitespace, percent-encoded host or other non-ASCII character before the query`
}

/**
 * What a redirect URI is matched on — ONE rule on web, iOS and Android (shared vectors:
 * `native/tests/redirect-vectors.json`). The key is `scheme host path`, space-separated:
 *  - scheme and host lowercased; a default port (80 for http, 443 for https) dropped, any other kept;
 *  - the path as written (percent-encoding NOT decoded), `/` for an empty http(s) path, and the
 *    whole scheme-specific part for an opaque URI (`app:cb` → path `cb`, host empty);
 *  - dot segments resolved (`/a/../cb` is `/cb`); query and fragment ignored; `app:/cb` and
 *    `app:///cb` are the same target;
 *  - refused (null): a backslash, raw whitespace or a percent-encoded dot before the query, a
 *    percent-encoded authority, and anything non-ASCII before the query (write internationalised
 *    hosts in punycode).
 * Null when the URL cannot be parsed.
 */
export function redirectTarget(url: string | URL): string | null {
  // Spellings the three URL parsers disagree on are refused on every target instead: a backslash
  // (a separator only to the WHATWG parser), raw whitespace, and percent-encoded dots (`%2e`,
  // dot segments only to WHATWG). Checked before the query and fragment only.
  const head = String(url).split(/[?#]/, 1)[0] ?? ''
  if (/[\\\s]|%2e/i.test(head) || /^[a-z][a-z0-9+.-]*:\/\/[^/]*%/i.test(head)) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const scheme = u.protocol.slice(0, -1).toLowerCase()
  // Native parsers do not convert an internationalised host to punycode: refuse what was not written in ASCII.
  // oxlint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(head)) return null
  const path = u.pathname === '' && (scheme === 'http' || scheme === 'https') ? '/' : u.pathname

  return `${scheme} ${u.host.toLowerCase()} ${path}`
}

/**
 * Validate the redirect back. Returns the authorization code; the flow is single-use, so the
 * caller must delete it either way. Checked in this order: expiry, that the flow belongs to this
 * issuer and was started in this browser (`binding`), that the callback arrived at the flow's own
 * redirect URI, the provider's error, `state`, `iss` (RFC 9207), then the code.
 */
export function parseCallback(
  callback: string | URL,
  flow: PendingFlow,
  meta: OidcMetadata,
  binding: string,
  opts: { now?: number | undefined } = {},
): { code: string } {
  const { now = Date.now() } = optionsObject(opts, '{ now }')
  let p: URLSearchParams
  try {
    p = new URL(callback).searchParams
  } catch {
    throw new AuthError('invalid_callback', 'the callback must be an absolute URL — pass the public URL the provider redirected to, not a path')
  }
  // Written so that anything but a number of at most the lifetime (NaN included) is expired.
  if (!(now - flow.createdAt <= FLOW_TTL_MS)) throw new AuthError('flow_expired', 'authorization attempt expired')
  // A flow started for another provider must never reach this provider's token endpoint.
  if (flow.issuer !== meta.issuer) {
    throw new AuthError('issuer_mismatch', 'pending authorization was started for another issuer (mix-up)')
  }
  // Login CSRF: an attacker's own callback URL, completed in the victim's browser, finds the
  // attacker's flow — but that flow carries the attacker's binding, not this browser's.
  if (!binding || flow.binding !== binding) {
    throw new AuthError('unbound_flow', 'this sign-in was started in another browser (or the flow binding cookie is missing)')
  }
  // RFC 9700 §4.4 mix-up defence without `iss`: each provider has its own redirect URI, so a
  // callback that arrives anywhere but the flow's own redirect URI came from another provider.
  // Fail CLOSED: a spelling the matcher refuses (null) never matches anything, itself included.
  const got = redirectTarget(callback)
  const want = redirectTarget(flow.redirectUri)
  if (got === null || want === null || got !== want) {
    throw new AuthError(
      'redirect_mismatch',
      "callback did not arrive at this sign-in's redirect URI (OAuth mix-up, or a server behind a proxy passing its internal URL — pass the public URL, or only the path and query to createAuth().handleCallback)",
    )
  }
  const err = p.get('error')
  if (err) throw new AuthError('provider_error', `provider returned "${err}"`)
  if (!timingSafeEqual(p.get('state') ?? '', flow.state)) throw new AuthError('state_mismatch', 'state mismatch')
  const iss = p.get('iss')
  if (iss !== null && iss !== meta.issuer) throw new AuthError('issuer_mismatch', 'callback iss mismatch (mix-up)')
  if (iss === null && meta.authorization_response_iss_parameter_supported) {
    throw new AuthError('issuer_missing', 'provider advertises iss but callback omitted it')
  }
  const code = p.get('code')
  if (!code) throw new AuthError('missing_code', 'callback has no code')

  return { code }
}

/**
 * The opaque key a `FlowStore` holds a flow under: a digest of the state AND of who started it
 * (issuer, client, redirect URI) AND in which browser (`binding`). Another provider's instance, or
 * another browser presenting the same `state`, computes another key and never even reads the
 * flow, so taking and checking it are one atomic step in any key-value store.
 */
export async function flowKey(
  state: string,
  owner: { issuer: string; clientId: string; redirectUri: string; binding: string },
): Promise<string> {
  const material = JSON.stringify(['pyreon.auth.flow.v1', state, owner.issuer, owner.clientId, owner.redirectUri, owner.binding])
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material))))
}

/** Length-leaking-only comparison; both inputs are non-secret-length tokens we generated. Internal: not exported from the package. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)

  return d === 0
}

export interface TokenResponse {
  access_token: string
  token_type: string
  id_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}

/**
 * POST to the token endpoint and validate the response: JSON object, a non-empty
 * `access_token`, `token_type` Bearer. Shared by the code exchange and refresh so
 * both paths enforce the same rules.
 */
async function postToken(
  meta: OidcMetadata,
  body: Record<string, string>,
  opts: RequestOptions,
): Promise<TokenResponse> {
  // The POST carries the code + PKCE verifier (or a refresh token): never over
  // cleartext, whether the metadata came from discovery or was passed explicitly.
  assertHttps(meta.token_endpoint, 'token_endpoint')
  const init: RequestInit = {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(body),
  }
  const read = async (res: Response): Promise<TokenResponse> => {
    // 429 and 5xx are the provider being unavailable (retry later); anything else is a refusal.
    if (res.status === 429 || res.status >= 500) throw new AuthError('provider_unavailable', `token endpoint returned ${res.status}`)
    if (!res.ok) throw new AuthError('token_exchange_failed', `token endpoint returned ${res.status}`)
    try {
      return (await res.json()) as TokenResponse
    } catch {
      throw new AuthError('bad_token_response', 'token response is not JSON')
    }
  }
  const tokens = await request(meta.token_endpoint, { init, read }, opts)
  if (tokens === null || typeof tokens !== 'object') {
    throw new AuthError('bad_token_response', 'token response is not a JSON object')
  }
  if (typeof tokens.access_token !== 'string' || !tokens.access_token || String(tokens.token_type).toLowerCase() !== 'bearer') {
    throw new AuthError('bad_token_response', 'token response missing a bearer access_token')
  }

  return tokens
}

/** Exchange the code (PKCE verifier, no client secret — public client). */
export function exchangeCode(
  meta: OidcMetadata,
  client: ClientConfig,
  flow: PendingFlow,
  code: string,
  opts: RequestOptions = {},
): Promise<TokenResponse> {
  if (flow.clientId !== client.clientId || flow.issuer !== meta.issuer) {
    return Promise.reject(new AuthError('issuer_mismatch', 'this pending authorization belongs to another client or issuer'))
  }

  return postToken(
    meta,
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: flow.redirectUri,
      client_id: client.clientId,
      code_verifier: flow.codeVerifier,
    },
    opts,
  )
}

/**
 * Exchange a refresh token for fresh tokens (public client). The provider may
 * rotate the refresh token; when the response carries none, keep using the old one.
 */
export function refreshTokens(
  meta: OidcMetadata,
  client: ClientConfig,
  refreshToken: string,
  opts: RequestOptions = {},
): Promise<TokenResponse> {
  return postToken(meta, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.clientId }, opts)
}

/**
 * Revoke a token at the provider (RFC 7009) — a public client, so the request carries `client_id`
 * and no secret. Revoking the refresh token also ends the access tokens of its grant at most
 * providers (RFC 7009 §2.1); `signOut()` revokes both anyway. The provider answers 200 for a token
 * it does not know, so success means "not usable any more", not "was valid". Throws
 * `no_revocation_endpoint` when the provider advertises none, `provider_unavailable` on 429 / 5xx,
 * `revocation_failed` on any other refusal, `network_error` when it cannot be reached (or `signal`
 * aborts it), `timeout` past `timeoutMs` (default 30 s).
 */
export async function revokeToken(
  meta: OidcMetadata,
  client: Pick<ClientConfig, 'clientId'>,
  token: string,
  opts: RequestOptions & { tokenTypeHint?: 'refresh_token' | 'access_token' | undefined } = {},
): Promise<void> {
  const { tokenTypeHint } = opts
  if (!meta.revocation_endpoint) throw new AuthError('no_revocation_endpoint', 'the provider advertises no revocation_endpoint')
  // The POST carries a live token: never over cleartext.
  assertHttps(meta.revocation_endpoint, 'revocation_endpoint')
  const body: Record<string, string> = { token, client_id: client.clientId }
  if (tokenTypeHint) body.token_type_hint = tokenTypeHint
  const init: RequestInit = {
    method: 'POST',
    redirect: 'error',
    // A sign-out that navigates away (provider logout) must not cancel the request in a browser.
    keepalive: true,
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(body),
  }
  const read = async (res: Response): Promise<void> => {
    if (res.status === 429 || res.status >= 500) throw new AuthError('provider_unavailable', `revocation endpoint returned ${res.status}`)
    if (!res.ok) throw new AuthError('revocation_failed', `revocation endpoint returned ${res.status}`)
  }
  await request(meta.revocation_endpoint, { init, read }, opts)
}

/**
 * RP-initiated logout URL (OpenID Connect RP-Initiated Logout 1.0), or null when
 * the provider advertises no `end_session_endpoint`. Navigate the user agent there
 * to end the session AT THE PROVIDER — clearing local state alone leaves the user
 * signed in at Google/Keycloak, and the next sign-in completes without a prompt.
 */
export function endSessionUrl(
  meta: OidcMetadata,
  opts: { idTokenHint?: string; postLogoutRedirectUri?: string; clientId?: string; state?: string } = {},
): string | null {
  if (!meta.end_session_endpoint) return null
  const u = new URL(assertHttps(meta.end_session_endpoint, 'end_session_endpoint').href)
  if (opts.idTokenHint) u.searchParams.set('id_token_hint', opts.idTokenHint)
  if (opts.clientId) u.searchParams.set('client_id', opts.clientId)
  if (opts.postLogoutRedirectUri) u.searchParams.set('post_logout_redirect_uri', opts.postLogoutRedirectUri)
  if (opts.state) u.searchParams.set('state', opts.state)

  return u.toString()
}
