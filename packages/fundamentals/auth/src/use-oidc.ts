import { computed, getCurrentScope, onScopeDispose } from '@pyreon/reactivity'
import { _isRefused, _lastingWith, _location, _writeHistory } from '@pyreon/reactivity/internal'
import { createAuth, memoryFlowStore } from './auth'
import type { AuthStatus, FlowStore, SignOutOptions, SignOutResult } from './auth'
import { FLOW_TTL_MS } from './oidc'
import type { FetchLike, PendingFlow } from './oidc'
import { randomToken } from './pkce'

/** The Keychain class of the native session store: the `accessibility` values of `useSecureStorage`. */
export type OidcSessionAccessibility =
  | 'afterFirstUnlock'
  | 'afterFirstUnlockThisDeviceOnly'
  | 'whenUnlocked'
  | 'whenUnlockedThisDeviceOnly'
  | 'whenPasscodeSetThisDeviceOnly'

/**
 * Options for {@link useOidc}. Literal values in shared source also lower to the native
 * containers (`PyreonOidcAuth`); the web-only options are ignored there.
 */
export interface UseOidcOptions {
  /** The OIDC issuer (discovery). */
  issuer: string
  clientId: string
  /** Where the provider returns to on the web — a page of this app (https). */
  redirectUri: string
  /**
   * The redirect the native apps use — a custom scheme (`com.example.app:/oauth`) or a
   * claimed https link. Defaults to `redirectUri`. Not used on the web.
   */
  nativeRedirectUri?: string | undefined
  /** Default `openid profile email`. Add `offline_access` to receive a refresh token. */
  scope?: string | undefined
  /** Where the provider sends the user after `signOut({ endProviderSession: true })`. */
  postLogoutRedirectUri?: string | undefined
  /** Extra authorization parameters (`prompt`, `login_hint`, Google's `access_type`). */
  authorizationParams?: Record<string, string> | undefined
  /**
   * Native only: the iOS Keychain accessibility class the session (refresh and access tokens) is stored with.
   * Default `'afterFirstUnlockThisDeviceOnly'`: readable while locked after the first unlock (a background refresh
   * works) and never restored onto another device, so a user who restores a backup onto a new iPhone signs in again
   * there. `'afterFirstUnlock'` keeps the 0.55 behaviour (an encrypted backup moves the session). Must be a string
   * literal. Android always keeps the session on the device (the Keystore key is never backed up) and records the
   * class without enforcing an unlock requirement; the web ignores it (it holds tokens in memory). Same values as
   * `useSecureStorage({ accessibility })` in `@pyreon/hooks`.
   */
  sessionAccessibility?: OidcSessionAccessibility | undefined
  /** Web only: where pending sign-ins live. Default `sessionStorageFlowStore()` in a browser. */
  flows?: FlowStore | undefined
  /** Web only: navigate to the provider. Default `location.assign`. */
  redirect?: ((url: string) => void) | undefined
  /** Web only: the fetch to use. */
  fetch?: FetchLike | undefined
  /**
   * Web only: how long each request to the provider may take before it fails with the error
   * code `timeout`. Default 30 000 ms; `0`, `Infinity` or a value above 2 147 483 647 (the
   * largest timer delay) disables it; a negative number or `NaN` throws. The native transports
   * bound each request with their own 30 s timeout, reported as the same `timeout` code.
   */
  timeoutMs?: number | undefined
}

/**
 * A reactive OIDC session with the SAME surface on web, iOS and Android: every member is
 * read as a call (`auth.status()`), and the strings it returns — status spellings and error
 * codes — are identical on all three targets.
 *
 * Persistence is NOT the same. Native keeps the session in the Keychain / Keystore, so a
 * relaunch is still signed in. The web holds tokens in memory only, so a reload starts at
 * `signedOut` — deliberately: tokens in `localStorage` / `sessionStorage` are readable by
 * any script on the page, which makes one XSS bug a stolen long-lived session. Call
 * `signIn()` again on load (silent while the provider session lasts), or keep the session
 * server-side behind an HttpOnly cookie (`signSession`).
 */
export interface UseOidcResult {
  /** `signedOut` | `signingIn` | `signedIn` | `error`. */
  status(): AuthStatus
  /** A sign-in is on its way: `status()` is `signingIn`. On the web only; shared source compares `status()`. */
  pending(): boolean
  isAuthenticated(): boolean
  /** The verified `sub` claim, or null. */
  subject(): string | null
  /** A verified string claim (`email`, `name`, …) of the signed-in user, or null. */
  claim(name: string): string | null
  /** The access token, or null — also once it has expired (see `expiresAt()`); `refresh()` gets a new one. */
  accessToken(): string | null
  /** When the access token expires (epoch milliseconds), or null. */
  expiresAt(): number | null
  /** The last failure's code (`bad_nonce`, `provider_error`, `cancelled`, …), or `undefined`. */
  error(): string | undefined
  /** Start sign-in: the web navigates to the provider; native opens the system browser. */
  signIn(): Promise<void>
  /** Exchange the refresh token for fresh tokens. */
  refresh(): Promise<void>
  /**
   * Sign out: the session is cleared at once; the tokens are revoked at the provider when it
   * advertises a `revocation_endpoint` (RFC 7009), and `endProviderSession` also ends the provider
   * session. Resolves with what the provider did.
   */
  signOut(opts?: SignOutOptions): Promise<SignOutResult>
  /** Complete a sign-in from a callback URL. `useOidc` already does this on the redirect page. */
  handleCallback(url: string): Promise<void>
}

const FLOW_PREFIX = 'pyreon.auth.flow.'
const MAX_SESSION_FLOWS = 16
const TAB_BINDING_KEY = 'pyreon.auth.binding'

// One store per Storage, so every useOidc in a tab shares it (and its redirect-URI claims).
const sessionStores = new WeakMap<Storage, FlowStore>()

/**
 * A flow store over `sessionStorage` — the default `useOidc` uses in a browser.
 *
 * The pending flow (state, nonce, PKCE verifier) must survive the provider round trip, and
 * in a browser that round trip is a full page load: an in-memory store is gone when the user
 * comes back, so every sign-in would fail with `unknown_flow`. `sessionStorage` is per tab
 * and cleared when the tab closes — the standard home for a browser client's pending
 * authorization. Being private to the tab, it also binds every flow to this browser
 * (`tabScoped`). Entries are read-and-deleted, and expired or excess ones are swept on save.
 */
export function sessionStorageFlowStore(storage?: Storage): FlowStore {
  const s = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
  if (s === null) throw new Error('[Pyreon] auth: sessionStorageFlowStore needs a browser — pass a Storage, or use memoryFlowStore() on a server')
  let store = sessionStores.get(s)
  if (store === undefined) {
    store = storageFlowStore(s)
    sessionStores.set(s, store)
  }

  return store
}

function storageFlowStore(storage: Storage): FlowStore {
  const pending = (): { key: string; createdAt: number }[] => {
    const out: { key: string; createdAt: number }[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key?.startsWith(FLOW_PREFIX)) continue
      let createdAt = 0
      try {
        createdAt = Number((JSON.parse(storage.getItem(key) ?? 'null') as PendingFlow | null)?.createdAt) || 0
      } catch {
        // unreadable: oldest, swept first
      }
      out.push({ key, createdAt })
    }

    return out.sort((a, b) => a.createdAt - b.createdAt)
  }

  return {
    tabScoped: true,
    save(key, flow) {
      let entries = pending()
      const now = Date.now() // Not the time of the flow, which is later than the clock when that went back.
      for (const e of entries) if (now - e.createdAt > FLOW_TTL_MS) storage.removeItem(e.key)
      entries = pending()
      while (entries.length >= MAX_SESSION_FLOWS) storage.removeItem(entries.shift()!.key)
      storage.setItem(FLOW_PREFIX + key, JSON.stringify(flow))
    },
    take(key) {
      const k = FLOW_PREFIX + key
      const raw = storage.getItem(k)
      storage.removeItem(k)
      if (raw === null) return null
      try {
        return JSON.parse(raw) as PendingFlow
      } catch {
        return null
      }
    },
  }
}

/**
 * This tab's flow binding, for a caller-supplied store that is not tab-scoped. Kept in
 * `sessionStorage` (per tab, unreachable from other sites), random per instance where there is
 * none (a server render never completes a callback).
 */
function tabBinding(): string {
  try {
    if (typeof sessionStorage !== 'undefined') {
      let b = sessionStorage.getItem(TAB_BINDING_KEY)
      if (!b) {
        b = randomToken()
        sessionStorage.setItem(TAB_BINDING_KEY, b)
      }

      return b
    }
  } catch {
    // storage blocked: fall through
  }

  return randomToken()
}

const isBrowser = () => typeof location !== 'undefined' && typeof history !== 'undefined'

/** True when `href` is a provider redirect to `redirectUri` (same origin + path, carrying state or an error). */
export function isRedirectFor(href: string, redirectUri: string): boolean {
  try {
    const here = new URL(href)
    const target = new URL(redirectUri, href)
    if (here.origin !== target.origin || here.pathname !== target.pathname) return false

    return here.searchParams.has('state') || here.searchParams.has('error')
  } catch {
    return false
  }
}

const CALLBACK_PARAMS = ['code', 'state', 'iss', 'error', 'error_description', 'error_uri', 'session_state']

/** How often, and how many times, a refused removal of the sign-in code is tried again: past Safari's 10 seconds. */
const SCRUB_RETRY_MS = 1000
const SCRUB_RETRIES = 10

/**
 * Take the sign-in code out of the address. A browser may refuse the write
 * (Safari: 100 history writes in 10 seconds). The code must not stay, so this
 * tries again until the address is clean, the user left it, or
 * {@link SCRUB_RETRIES} ran out. Also when the component has gone: a callback
 * page opens another page once the user is signed in.
 */
function scrubCallback(redirectUri: string): void {
  let retries = SCRUB_RETRIES

  const attempt = (): void => {
    if (!isBrowser() || !isRedirectFor(location.href, redirectUri)) return
    // The app may be on another page already, whose address was refused as well.
    const { pathname, search, hash } = _location()
    const clean = new URL(location.origin + pathname + search + hash)
    if (isRedirectFor(clean.href, redirectUri)) for (const p of CALLBACK_PARAMS) clean.searchParams.delete(p)
    _writeHistory('replaceState', history.state, clean.pathname + clean.search + clean.hash)
    if (!_isRefused()) return
    if (retries-- > 0) {
      setTimeout(attempt, SCRUB_RETRY_MS)
    } else if (process.env.NODE_ENV !== 'production') {
      // oxlint-disable-next-line no-console
      console.warn(
        `[Pyreon] auth: the browser refused to take the sign-in code out of the address ${SCRUB_RETRIES + 1} times, so it stays there until the next navigation. Find what writes the history that often (Safari allows 100 writes in 10 seconds).`,
      )
    }
  }

  attempt()
}

/**
 * A reactive OIDC sign-in, shared across web, iOS and Android.
 *
 * On the web it is {@link createAuth} with browser defaults: pending flows in
 * `sessionStorage`, navigation by `location.assign`, and — when the current page IS the
 * redirect — the callback completed automatically, with the authorization code removed from
 * the address bar and history before anything awaits. In shared source the same call lowers
 * to the native `PyreonOidcAuth`, which runs the system browser and keeps the session in the
 * Keychain / Keystore.
 *
 * Call it ONCE, at the app root, and pass `auth` down: each call is its own session object.
 *
 * @example
 * const auth = useOidc({
 *   issuer: 'https://accounts.example.com',
 *   clientId: 'app',
 *   redirectUri: 'https://app.example.com/callback',
 *   nativeRedirectUri: 'com.example.app:/oauth',
 * })
 * // <Button onPress={() => auth.signIn()}>Sign in</Button>
 * // <Text>{auth.isAuthenticated() ? auth.claim('email') : auth.status()}</Text>
 */
export function useOidc(opts: UseOidcOptions): UseOidcResult {
  // Another provider or client is another session.
  return _lastingWith([useOidc, opts.issuer, opts.clientId, opts.redirectUri], opts, makeOidc)
}

function makeOidc(opts: UseOidcOptions): UseOidcResult {
  const flows = opts.flows ?? (isBrowser() && typeof sessionStorage !== 'undefined' ? sessionStorageFlowStore() : memoryFlowStore())
  const auth = createAuth({
    issuer: opts.issuer,
    client: {
      clientId: opts.clientId,
      redirectUri: opts.redirectUri,
      ...(opts.scope === undefined ? {} : { scope: opts.scope }),
      ...(opts.authorizationParams === undefined ? {} : { authorizationParams: opts.authorizationParams }),
    },
    flows,
    ...(flows.tabScoped ? {} : { binding: tabBinding() }),
    redirect:
      opts.redirect ??
      ((url) => {
        if (isBrowser()) location.assign(url)
      }),
    ...(opts.fetch === undefined ? {} : { fetch: opts.fetch }),
    ...(opts.timeoutMs === undefined ? {} : { timeoutMs: opts.timeoutMs }),
  })
  // Release the redirect-URI claim with the component (a remount, a realm switch, HMR).
  if (getCurrentScope()) onScopeDispose(() => auth.dispose())
  const errorCode = computed(() => auth.error()?.code)

  if (isBrowser() && isRedirectFor(location.href, opts.redirectUri)) {
    const href = location.href
    // Scrub the code from the address bar and history FIRST: a code left in the URL leaks
    // through referrers and history, and a reload must not try to redeem it twice.
    scrubCallback(opts.redirectUri)
    void auth.handleCallback(href)
  }

  return {
    status: () => auth.status(),
    pending: () => auth.pending(),
    isAuthenticated: () => auth.status() === 'signedIn',
    subject: () => auth.claims()?.sub ?? null,
    claim: (name) => {
      const v = auth.claims()?.[name]
      return typeof v === 'string' ? v : null
    },
    // Never an expired token: once `expiresAt` has passed this is null — call `refresh()` for a new one.
    accessToken: () => {
      const exp = auth.expiresAt()

      return exp !== null && exp <= Date.now() ? null : (auth.tokens()?.access_token ?? null)
    },
    expiresAt: () => auth.expiresAt(),
    error: () => errorCode(),
    signIn: () => auth.signIn(),
    refresh: () => auth.refresh(),
    signOut: (o) =>
      auth.signOut({
        ...o,
        ...(o?.postLogoutRedirectUri === undefined && opts.postLogoutRedirectUri !== undefined
          ? { postLogoutRedirectUri: opts.postLogoutRedirectUri }
          : {}),
      }),
    handleCallback: (url) => auth.handleCallback(url),
  }
}
