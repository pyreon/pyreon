import { batch, isClient, signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { _holdsUntil, _isUsed, _loadAgain, _loadWhenBack, _resetState, _resetUser } from '@pyreon/reactivity/internal'
import {
  AuthError,
  FLOW_TTL_MS,
  beginAuthorization,
  discover,
  endSessionUrl,
  exchangeCode,
  flowKey,
  parseCallback,
  redirectTarget,
  redirectUriProblem,
  refreshTokens,
  requiresIdToken,
  resolveTimeoutMs,
  revokeToken,
} from './oidc'
import type { ClientConfig, FetchLike, OidcMetadata, PendingFlow, TokenResponse } from './oidc'
import { createJwksCache, jwksTimes, verifyIdToken } from './jwt'
import { claimRedirect } from './redirects'
import type { IdTokenClaims, JwksCache, JwksCacheOptions } from './jwt'

export type AuthStatus = 'signedOut' | 'signingIn' | 'signedIn' | 'error'

/**
 * Where a `PendingFlow` lives across the redirect. Must NOT be `localStorage`.
 *
 * Keys are opaque and computed by `@pyreon/auth` from the `state` AND the flow's owner (issuer,
 * client id, redirect URI) AND the browser binding. A store only maps keys to flows: another
 * provider's instance, or another browser presenting the same `state`, asks for a different key
 * and gets `null`, without touching the flow.
 */
export interface FlowStore {
  save(key: string, flow: PendingFlow): void | Promise<void>
  /** Read AND delete in one atomic step (Redis `GETDEL`): a flow is single-use. */
  take(key: string): PendingFlow | null | Promise<PendingFlow | null>
  /**
   * True only for a store private to one browser tab (`sessionStorageFlowStore`): nothing outside
   * the tab can read or write it, so it binds flows to the browser by itself and `createAuth`
   * needs no `binding`. Never set this on a store shared between users.
   */
  readonly tabScoped?: boolean
}

export interface AuthOptions {
  /** OIDC issuer (discovery). Omit when passing `metadata`. */
  issuer?: string
  /** Explicit endpoints for non-OIDC OAuth2 providers (github, facebook). */
  metadata?: OidcMetadata
  client: ClientConfig
  flows: FlowStore
  /**
   * Ties each pending sign-in to the browser that started it (login-CSRF defence). On a server:
   * `createFlowBinding(cookieHeader).value` when the sign-in starts (send its `setCookie`), and
   * `readFlowBinding(cookieHeader)` on the callback. Required unless `flows` is tab-scoped
   * (`sessionStorageFlowStore`); `useOidc` supplies it itself.
   */
  binding?: string | null | undefined
  /** Navigate the user agent to the provider. */
  redirect: (url: string) => void
  fetch?: FetchLike
  /** JWKS cache tuning (key-set max age, re-fetch throttle on an unknown `kid`). */
  jwks?: JwksCacheOptions
  /**
   * How long each request to the provider (discovery, the key set, the code exchange, a refresh,
   * a revocation) may take, response body included, before it fails with `AuthError` `timeout`.
   * Default 30 000 ms; `0`, `Infinity` or a value above 2 147 483 647 (about 24.8 days, the largest
   * timer delay) disables it. A negative number, `NaN` or a non-number throws `AuthError`
   * `invalid_timeout` here. A refresh that times out keeps the session (status `error`, code
   * `timeout`) and the next `refresh()` sends a new request — but see the README on refresh-token
   * rotation: a provider that rotated the token before the client gave up may treat that retry as
   * token reuse and end the session. Raise this for a slow provider that rotates refresh tokens.
   */
  timeoutMs?: number | undefined
}

export interface SignOutOptions {
  /**
   * Also end the session AT THE PROVIDER (RP-initiated logout) by redirecting to its
   * `end_session_endpoint`. Without it only local state is cleared, and the next
   * sign-in completes silently because the provider still has a session.
   * Ignored when the provider advertises no end-session endpoint.
   */
  endProviderSession?: boolean
  /** Where the provider sends the user afterwards (must be registered with it). */
  postLogoutRedirectUri?: string
  /**
   * Revoke the session's refresh and access tokens at the provider (RFC 7009) when it advertises a
   * `revocation_endpoint`. Default true. Without it, a copied token stays usable until it expires
   * (a refresh token often for weeks). The local session is cleared at once either way; the
   * provider-logout redirect waits for the revocation (at most 5 s).
   */
  revokeTokens?: boolean
}

/** What `signOut()` did at the provider. The local session is always cleared. */
export interface SignOutResult {
  /**
   * True when every token the session HELD when `signOut()` was called was revoked at the provider.
   * False when nothing was revoked: no session, `revokeTokens: false`, no advertised
   * `revocation_endpoint`, or a failure (`error`). A sign-in or refresh still in flight at sign-out
   * is not covered: its token response, when it arrives, is discarded and revoked in the
   * background (best effort, reported nowhere).
   */
  revoked: boolean
  /** Why a revocation failed (`network_error`, `provider_unavailable`, `revocation_failed`), or `undefined`. */
  error: AuthError | undefined
}

export interface Auth {
  status: Signal<AuthStatus>
  /** A sign-in is on its way: `status()` is `signingIn`. A `refresh()` keeps the session, so it is not. */
  pending(): boolean
  tokens: Signal<TokenResponse | null>
  /**
   * The ID token's claims — set only after the token's signature (against the
   * provider's published JWKS), `iss`, `aud`, expiry and this flow's `nonce` were
   * all verified. `null` when signed out or when the provider sends no ID token
   * (OAuth2-only providers such as GitHub). Never read identity from
   * `tokens().id_token` directly — that is the raw, unverified token.
   */
  claims: Signal<IdTokenClaims | null>
  /** When the access token expires (epoch ms), from `expires_in`; null if the provider did not say. */
  expiresAt: Signal<number | null>
  /** What the last sign-in or refresh failed with, or `undefined`. */
  error: Signal<AuthError | undefined>
  /** Send the user to the provider. While a sign-out still clears the page it waits for that, and another one cancels it. */
  signIn(): Promise<void>
  /**
   * Complete a sign-in from the callback: an absolute URL, or the request's path and query
   * (`/auth/callback?code=…`), which is resolved against the configured redirect URI's origin.
   * Behind a TLS-terminating proxy pass the path, never the server's internal absolute URL.
   */
  handleCallback(url: string): Promise<void>
  /**
   * Exchange the refresh token for fresh tokens. A new ID token must verify and
   * name the SAME `sub` — a refresh can never switch the signed-in user. Fails
   * (status `error`, session cleared) when there is no refresh token or the
   * provider refuses it; the user must sign in again.
   */
  refresh(): Promise<void>
  /**
   * Clear the session (synchronously) and, in a browser, everything else that belongs to the user
   * in every Pyreon package (`resetScope('user')`). A sign-in on its way ends too: when the provider
   * still answers it, `handleCallback()` refuses that (`unknown_flow`) and sends no code. Then revoke
   * the tokens at the provider when it advertises a `revocation_endpoint` (RFC 7009), and with
   * `endProviderSession` end the provider session too. Resolves when all of that is done, so navigate
   * after it. Rejects only when a reset failed, after everything else ran, and then loads the page
   * again as a document.
   */
  signOut(opts?: SignOutOptions): Promise<SignOutResult>
  /**
   * Release this instance's claim on its redirect URI (see "one redirect URI per provider").
   * `useOidc` calls it when its scope is disposed; call it yourself for a `createAuth` you
   * create and throw away (a per-request server instance).
   */
  dispose(): void
}

/** Reactive auth state machine over the OIDC primitives. */
export function createAuth(opts: AuthOptions): Auth {
  const issuerName = (opts.issuer ?? opts.metadata?.issuer ?? '').replace(/\/$/, '')
  if (opts.binding === undefined && !opts.flows.tabScoped) {
    throw new Error(
      '[Pyreon] auth: createAuth needs `binding` to tie each sign-in to the browser that started it (login CSRF). ' +
        'On a server pass createFlowBinding(cookieHeader).value when signing in and readFlowBinding(cookieHeader) on the callback; ' +
        'in a browser use sessionStorageFlowStore() or useOidc.',
    )
  }
  // Explicit metadata says up front whether the provider sends RFC 9207 `iss`; discovery says so at sign-in.
  if (redirectTarget(opts.client.redirectUri) === null) {
    throw new Error(`[Pyreon] auth: ${redirectUriProblem(opts.client.redirectUri)}.`)
  }
  // Checked at construction, so a bad value is a configuration error now, not a failed sign-in later.
  resolveTimeoutMs(opts.timeoutMs)
  resolveTimeoutMs(opts.jwks?.timeoutMs, 'jwks.timeoutMs')
  if (opts.jwks) jwksTimes(opts.jwks, 'jwks.')
  // EVERY check that can throw runs above this line. claimRedirect registers the redirect URI
  // process-wide, and a throw after it returns no Auth to dispose: the claim would leak and refuse
  // the next, correctly configured provider on the same URI. Nothing below throws.
  const knownIss = opts.metadata ? opts.metadata.authorization_response_iss_parameter_supported === true : undefined
  let claim = claimRedirect(opts.client.redirectUri, issuerName, knownIss)
  let disposed = false
  // A disposed instance is not retired: a later sign-in or callback registers it again (and is
  // refused like a new instance would be if the URI is now shared with a provider without `iss`).
  const ensureClaim = () => {
    if (!disposed) return
    try {
      claim = claimRedirect(opts.client.redirectUri, issuerName, knownIss)
    } catch (e) {
      throw new AuthError('redirect_shared', e instanceof Error ? e.message.replace(/^\[Pyreon\] auth: /, '') : String(e))
    }
    disposed = false
    hold()
  }
  // A tab-scoped store binds flows to the browser by itself. `null` (no binding cookie on this
  // request) is a runtime condition, not a configuration error: the callback fails `unbound_flow`.
  const binding = opts.binding ?? (opts.flows.tabScoped ? 'tab' : '')
  // From the configuration alone, so a callback finds its flow before any request to the provider.
  const owner = { issuer: issuerName, clientId: opts.client.clientId, redirectUri: opts.client.redirectUri, binding }
  const status = signal<AuthStatus>('signedOut')
  const tokens = signal<TokenResponse | null>(null)
  const claims = signal<IdTokenClaims | null>(null)
  const expiresAt = signal<number | null>(null)
  const error = signal<AuthError | undefined>(undefined)
  // Bumped by signOut/new attempts so a late async result can never resurrect a session.
  let epoch = 0
  const order = signOutOrder(JSON.stringify([issuerName, opts.client.clientId]))
  let metaPromise: Promise<OidcMetadata> | undefined
  let metaResolved: OidcMetadata | undefined
  let jwks: JwksCache | undefined
  // Every request to the provider runs under this deadline (see RequestOptions).
  const timeoutMs = opts.timeoutMs
  const meta = () =>
    (metaPromise ??= (opts.metadata ? Promise.resolve(opts.metadata) : discover(opts.issuer ?? '', { fetch: opts.fetch, timeoutMs })).then(
      (m) => {
        metaResolved = m
        return m
      },
      (e) => {
        metaPromise = undefined
        throw e
      },
    ))

  /**
   * Verify an ID token against the provider's keys (cached; re-fetched once on an
   * unknown kid, so key rotation works). A provider that returns an ID token but
   * publishes no keys is refused rather than trusted.
   */
  const verify = async (m: OidcMetadata, idToken: string, nonce: string | undefined): Promise<IdTokenClaims> => {
    if (!m.jwks_uri) {
      throw new AuthError('no_jwks', 'provider returned an id_token but publishes no jwks_uri to verify it')
    }
    jwks ??= createJwksCache(m, { ...opts.jwks, fetch: opts.jwks?.fetch ?? opts.fetch, timeoutMs: opts.jwks?.timeoutMs ?? timeoutMs })
    return verifyIdToken(idToken, jwks, m, { clientId: opts.client.clientId, ...(nonce === undefined ? {} : { nonce }) })
  }

  // Bumped whenever the session itself changes (commit or clear). A refresh only applies its
  // result to the session it started from — see doRefresh.
  let sessionGen = 0
  const commit = (t: TokenResponse, verified: IdTokenClaims | null) => {
    sessionGen++
    _isUsed() // Somebody is there now, also without a click.
    batch(() => {
      tokens.set(t)
      claims.set(verified)
      expiresAt.set(typeof t.expires_in === 'number' ? Date.now() + t.expires_in * 1000 : null)
      error.set(undefined)
      status.set('signedIn')
    })
  }

  const clear = () => {
    sessionGen++
    batch(() => {
      tokens.set(null)
      claims.set(null)
      expiresAt.set(null)
    })
  }

  const fail = (e: unknown) => {
    batch(() => {
      error.set(e instanceof AuthError ? e : new AuthError('unknown', String(e)))
      clear()
      status.set('error')
    })
  }

  /**
   * A token response that arrived but will never be used — a sign-out or a newer attempt
   * overtook the exchange or refresh that asked for it, or its ID token failed — is revoked at
   * the provider (best effort, in the background) instead of being dropped while still valid.
   * Only the tokens THIS response issued, never one the live session holds (a refresh that did
   * not rotate returns no refresh token, and the session keeps using the old one).
   */
  const discardIssued = (m: OidcMetadata, t: TokenResponse): void => {
    if (!m.revocation_endpoint) return
    const held = tokens.peek()
    const live = new Set([held?.access_token, held?.refresh_token])
    const issued: [string, 'refresh_token' | 'access_token'][] = []
    if (t.refresh_token && !live.has(t.refresh_token)) issued.push([t.refresh_token, 'refresh_token'])
    if (t.access_token && !live.has(t.access_token)) issued.push([t.access_token, 'access_token'])
    for (const [token, hint] of issued) {
      revokeToken(m, opts.client, token, { tokenTypeHint: hint, fetch: opts.fetch, timeoutMs }).catch(() => {})
    }
  }

  // The refresh in flight, and the session generation it was started for.
  let refreshing: { gen: number; done: Promise<void> } | undefined
  const doRefresh = async (): Promise<void> => {
    // A refresh never bumps the epoch: starting one must not discard a sign-in or callback in
    // flight. It applies its result only while nothing else happened — no new attempt or sign-out
    // (the epoch) and no other commit (the session generation).
    const my = epoch
    const gen = sessionGen
    const current_ = () => my === epoch && gen === sessionGen
    // The response this refresh received, until it is committed or kept (see discardIssued).
    let issued: { m: OidcMetadata; t: TokenResponse } | undefined
    try {
      const current = tokens.peek()
      if (!current?.refresh_token) throw new AuthError('no_refresh_token', 'no refresh token — sign in again')
      const m = await meta()
      const t = await refreshTokens(m, opts.client, current.refresh_token, { fetch: opts.fetch, timeoutMs })
      issued = { m, t }
      // Providers may rotate the refresh token; keep the old one when they don't. A refresh
      // response may omit the ID token (OIDC Core §12.2): the session's identity stays, and its
      // last ID token stays the logout hint.
      const next: TokenResponse = { ...t, refresh_token: t.refresh_token ?? current.refresh_token }
      if (next.id_token === undefined && current.id_token !== undefined) next.id_token = current.id_token
      let verified = claims.peek()
      refuseNewIdentity(t, verified)
      if (t.id_token) {
        // A refreshed ID token carries no new nonce (OIDC Core §12.2) but must be
        // for the same user: a different `sub` means the session changed hands.
        let c: IdTokenClaims
        try {
          c = await verify(m, t.id_token, undefined)
        } catch (e) {
          // The token endpoint already ROTATED the refresh token: keep the new one even though the
          // new ID token cannot be checked right now (key set unreachable), or the retry would
          // present the spent token and a provider with reuse detection would revoke the family.
          if (e instanceof AuthError && TRANSIENT_REFRESH_ERRORS.has(e.code) && current_()) {
            batch(() => {
              // The new ID token is unverified: keep the previous one (the logout hint), or none.
              const { id_token: _unverified, ...rest } = next
              tokens.set(current.id_token === undefined ? rest : { ...rest, id_token: current.id_token })
              expiresAt.set(typeof next.expires_in === 'number' ? Date.now() + next.expires_in * 1000 : null)
              error.set(e)
              status.set('error')
            })
            issued = undefined

            return
          }
          throw e
        }
        if (c.sub !== verified?.sub) {
          throw new AuthError('subject_changed', 'refreshed id_token is for a different user — sign in again')
        }
        verified = c
      }
      if (!current_()) {
        discardIssued(m, t)

        return
      }
      commit(next, verified)
    } catch (e) {
      if (issued) discardIssued(issued.m, issued.t)
      if (!current_()) return
      // A transient failure (offline, the provider down) keeps the session for a retry: status
      // `error` with the code, tokens and refresh token kept, so `refresh()` can try again.
      // Anything else (the refresh token refused or revoked, a bad ID token) ends the session.
      if (e instanceof AuthError && TRANSIENT_REFRESH_ERRORS.has(e.code)) {
        batch(() => {
          error.set(e)
          status.set('error')
        })
      } else {
        fail(e)
      }
    }
  }

  /**
   * Revoke a signed-out session's tokens (RFC 7009): the refresh token first — at most providers that
   * also ends the access tokens of its grant — then the access token. Bounded by a timeout, so a
   * provider that never answers cannot hold up the logout redirect. Resolves to the first failure.
   */
  const revokeHeld = async (m: OidcMetadata, held: TokenResponse): Promise<AuthError | undefined> => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), REVOKE_TIMEOUT_MS)
    try {
      const results = await Promise.allSettled([
        ...(held.refresh_token
          ? [revokeToken(m, opts.client, held.refresh_token, { tokenTypeHint: 'refresh_token', fetch: opts.fetch, signal: ctl.signal, timeoutMs })]
          : []),
        revokeToken(m, opts.client, held.access_token, { tokenTypeHint: 'access_token', fetch: opts.fetch, signal: ctl.signal, timeoutMs }),
      ])
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
      if (!failed) return undefined

      return failed.reason instanceof AuthError ? failed.reason : new AuthError('unknown', String(failed.reason))
    } finally {
      clearTimeout(timer)
    }
  }

  // The end of the resets that ran when the last attempt started, whoever called them. It waits for that: they clear what is there.
  let waits: Promise<unknown> | undefined
  const start = (): number => {
    const my = ++epoch
    waits = _resetState().over
    batch(() => {
      status.set('signingIn')
      error.set(undefined)
    })

    return my
  }

  /** Back to nobody; an attempt in flight is dropped. */
  const forget = (): void => {
    epoch++
    batch(() => {
      clear()
      error.set(undefined)
      status.set('signedOut')
    })
    letGo()
  }

  // The app may sign out by itself (`resetScope('user')`). Held until `dispose()`, not as long as the object
  // returned here: an app that keeps only `const { tokens } = createAuth(…)` still shows the user.
  let release: (() => void) | undefined
  const hold = (): void => {
    release ??= _holdsUntil(() => {
      const was = status.peek()
      if (was === 'signedOut') return
      // The attempt started after this reset. A later one gives `over` a new value, and ends the attempt.
      if (was === 'signingIn' && waits && waits === _resetState().over) return clear()
      forget()
      // The user waits for this one, so it does not end without a word.
      if (was === 'signingIn') error.set(new AuthError('cancelled', "resetScope('user') ran while the sign-in was on its way"))
    })
  }
  /** A disposed instance that still has a session is held until the sign-out. */
  const letGo = (): void => {
    if (!disposed || status.peek() !== 'signedOut') return
    release?.()
    release = undefined
  }
  hold()

  const auth: Auth = {
    status,
    pending: () => status() === 'signingIn',
    tokens,
    claims,
    expiresAt,
    error,
    async signIn() {
      const my = start()
      if (waits) await waits
      if (my !== epoch) return
      // A reset failed, and the page is not shown again.
      const isEmptyPage = _resetState().joins !== undefined
      try {
        const m = await meta()
        if (my !== epoch) return
        ensureClaim()
        if (!claim.advertise(m.authorization_response_iss_parameter_supported === true)) {
          throw new AuthError(
            'redirect_shared',
            `another provider shares the redirect URI ${opts.client.redirectUri} and ${m.issuer} does not send RFC 9207 \`iss\` — give each provider its own redirect URI`,
          )
        }
        const { url, flow } = await beginAuthorization(m, opts.client, binding, { now: order.start() })
        const key = await flowKey(flow.state, owner)
        if (my !== epoch) return
        await opts.flows.save(key, flow)
        if (my === epoch) opts.redirect(url)
      } catch (e) {
        if (my !== epoch) return
        fail(e)
        // It was to leave the document behind, and goes nowhere now.
        if (isEmptyPage) _loadAgain()
      }
    },
    async handleCallback(url) {
      const my = start()
      if (waits) await waits
      if (my !== epoch) return
      // The response the exchange received, until it is committed (see discardIssued).
      let issued: { m: OidcMetadata; t: TokenResponse } | undefined
      try {
        const href = callbackHref(url, opts.client.redirectUri)
        const params = new URL(href).searchParams
        ensureClaim()
        if (!binding) throw new AuthError('unbound_flow', 'no flow binding on this request — the sign-in was started in another browser, or its cookie expired')
        // The key includes this instance's issuer, client, redirect URI and browser binding, so
        // only the flow THIS client started in THIS browser can come back; another instance's
        // flow is never read, let alone consumed.
        const key = await flowKey(params.get('state') ?? '', owner)
        const flow = await opts.flows.take(key)
        if (!flow || order.isOver(flow)) {
          // A provider error (e.g. the user cancelled) may come back without the
          // state; say what the provider said instead of "unknown flow".
          const providerError = params.get('error')
          if (providerError) throw new AuthError('provider_error', `provider returned "${providerError}"`)
          throw new AuthError('unknown_flow', 'no pending authorization for this state in this browser')
        }
        // The first request to the provider: only a callback that belongs to a pending flow gets here.
        const m = await meta().catch(async (e: unknown) => {
          // The provider was unreachable before the code was used: keep the flow, so the callback can be
          // retried, unless a sign-out or a newer attempt replaced it.
          try {
            if (my === epoch) await opts.flows.save(key, flow)
          } catch {
            // The provider's error is the one to report, also when the store fails now.
          }
          throw e
        })
        if (my !== epoch) return // A sign-out or a newer attempt came first: the code goes nowhere.
        claim.advertise(m.authorization_response_iss_parameter_supported === true)
        // On a redirect URI another provider also uses, only `iss` says who answered: require it.
        const { code } = parseCallback(href, flow, claim.shared() ? { ...m, authorization_response_iss_parameter_supported: true } : m, binding)
        const t = await exchangeCode(m, opts.client, flow, code, { fetch: opts.fetch, timeoutMs })
        issued = { m, t }
        // An OpenID Connect sign-in ends with an ID token (OIDC Core §3.1.3.3). Without one there
        // is no verified identity and the nonce — what binds the result to this browser — was
        // never checked, so the response is refused and its tokens discarded.
        if (!t.id_token && requiresIdToken(m, opts.client)) {
          throw new AuthError(
            'missing_id_token',
            'the token response has no id_token although the sign-in requested the openid scope (OIDC Core §3.1.3.3) — register the client for OpenID Connect at the provider, or drop openid from scope to use plain OAuth 2.0',
          )
        }
        // An ID token is identity, so it must verify before the session counts:
        // signature, iss / aud / expiry, and THIS flow's nonce (which binds the
        // token to the browser that started it).
        const verified = t.id_token ? await verify(m, t.id_token, flow.nonce) : null
        if (my !== epoch) {
          // A sign-out (or a newer attempt) overtook this exchange: the tokens are never used.
          discardIssued(m, t)

          return
        }
        commit(t, verified)
      } catch (e) {
        if (issued) discardIssued(issued.m, issued.t)
        if (my === epoch) fail(e)
      }
    },
    refresh() {
      // One refresh in flight per instance: with rotating refresh tokens and reuse detection, a
      // second concurrent call would present the already-rotated token and the provider would
      // revoke the whole token family.
      // Keyed by the session generation: after a sign-out and a new sign-in, a refresh still in
      // flight belongs to the old session and must not be handed to a caller of the new one.
      if (refreshing && refreshing.gen === sessionGen) return refreshing.done
      const entry = { gen: sessionGen, done: Promise.resolve() }
      entry.done = doRefresh().finally(() => {
        if (refreshing === entry) refreshing = undefined
      })
      refreshing = entry

      return entry.done
    },
    dispose() {
      claim.release()
      disposed = true
      letGo()
    },
    async signOut(o) {
      order.signOut()
      const held = tokens.peek()
      const idToken = held?.id_token
      let cleared = Promise.resolve()
      let my = epoch
      // One update: the page leaves with the user, so nothing on it reads the claims of nobody.
      batch(() => {
        forget()
        // Here: an effect that signs in again when nobody is there runs at the end of this update.
        my = epoch
        if (isClient) cleared = _resetUser()
      })
      const m = metaResolved
      /** Whether the page goes to the provider. */
      const endSession = (): boolean => {
        // A sign-in started while the revocation ran owns the page now: do not navigate it away.
        if (!o?.endProviderSession || !m || my !== epoch) return false
        const url = endSessionUrl(m, {
          ...(idToken ? { idTokenHint: idToken } : {}),
          clientId: opts.client.clientId,
          ...(o.postLogoutRedirectUri ? { postLogoutRedirectUri: o.postLogoutRedirectUri } : {}),
        })
        if (url) opts.redirect(url)

        return url !== null
      }
      // The revocation after it, because a reset ends the requests in flight.
      const broken = await cleared.then(() => undefined, (e: unknown) => ({ reason: e }))
      const canRevoke = !!held && o?.revokeTokens !== false && !!m?.revocation_endpoint
      const failure = canRevoke ? await revokeHeld(m, held) : undefined
      let leaves = false
      try {
        leaves = endSession()
      } finally {
        // The page stays empty: what the failed reset holds may still be there. A document load drops it.
        if (broken && !leaves && my === epoch) _loadAgain()
        else if (broken) _loadWhenBack(true)
      }
      if (broken) throw broken.reason

      return { revoked: canRevoke && failure === undefined, error: failure }
    },
  }

  return auth
}

const STEP_MS = 1000

/**
 * What came first in this tab, a sign-in or the sign-out of its client: the provider's answer to a sign-in from
 * before the sign-out is refused. It does not matter which store keeps the flows, and the sign-out waits for none.
 * The documents of a tab share it in `sessionStorage`: "Back" to the app, a sign-out there and "Forward" to the
 * provider brings such an answer. Where that cannot be written, and on a server, it lasts as long as the instance.
 *
 * It is an order, not a clock, and `Date.now()` cannot replace it: every start and every sign-out is a second or
 * more later than the one before, also when they follow at once or the clock goes back. A second, because a store
 * may keep no more of the time.
 *
 * A flow has its place in the order as `createdAt`, and its ten minutes count from there. That is later than the
 * clock after the clock went back: by an hour, and the flow can live for 70 minutes. After a clock that was years
 * ahead, the flows of this tab end with the tab.
 */
function signOutOrder(client: string) {
  const name = `pyreon.auth.order.${client}`
  let out = 0
  let last = 0
  const read = (): void => {
    // Some servers have a `sessionStorage` too, one for all their users.
    if (!isClient) return
    try {
      const noted = (sessionStorage.getItem(name) ?? '').split(' ').map(Number)
      // Anything else is damaged and counts as lost, or it would stay the last one for as long as the tab is open.
      const [notedOut = 0, notedLast = 0] = noted.map((n) => (Number.isSafeInteger(n) ? n : 0))
      out = Math.max(out, notedOut)
      last = Math.max(last, notedLast)
    } catch {
      // Blocked: what this instance knows is all there is.
    }
  }
  const next = (isSignOut: boolean): number => {
    read()
    last = Math.max(Date.now(), last + STEP_MS)
    if (isSignOut) out = last
    try {
      if (isClient) sessionStorage.setItem(name, `${out} ${last}`)
    } catch {
      // Blocked or full.
    }

    return last
  }

  return {
    /** The place of a new sign-in, for its `createdAt`. */
    start: () => next(false),
    signOut: () => void next(true),
    /** Whether a sign-out came after this sign-in had started. */
    isOver(flow: PendingFlow): boolean {
      read()

      return flow.createdAt <= out
    },
  }
}

/**
 * The callback as an absolute URL. A path (`/auth/callback?code=…`, what Node's `req.url` holds)
 * is resolved against the configured redirect URI's origin: behind a TLS-terminating proxy the
 * server's own request URL says `http://127.0.0.1:3000/…`, which is not the public URL the
 * provider redirected to. Forwarded headers are never consulted.
 */
function callbackHref(url: string, redirectUri: string): string {
  if (url.startsWith('/') && !url.startsWith('//')) return new URL(url, redirectUri).href
  try {
    return new URL(url).href
  } catch {
    throw new AuthError('invalid_callback', 'the callback must be an absolute URL, or the path and query of the request (e.g. Node\'s req.url)')
  }
}

/**
 * Identity is established at sign-in, where the nonce binds it to this browser. A refresh carries
 * no nonce, so it can confirm that identity but never introduce one. Checked BEFORE the refreshed
 * token is verified: it needs no keys, so the outcome cannot depend on whether the key set is
 * reachable (an outage must not turn this refusal into a kept session).
 */
function refuseNewIdentity(t: TokenResponse, held: IdTokenClaims | null): void {
  if (t.id_token && held === null) {
    throw new AuthError(
      'subject_changed',
      'refresh returned an id_token for a session that was signed in without one — sign in again with the openid scope to establish an identity',
    )
  }
}

/** Refresh failures that keep the session for a retry: the provider could not be reached or was unavailable. */
const TRANSIENT_REFRESH_ERRORS = new Set(['network_error', 'timeout', 'provider_unavailable', 'discovery_failed', 'jwks_failed'])

/** How long `signOut()` waits for the provider to revoke the tokens before it moves on. */
const REVOKE_TIMEOUT_MS = 5000

/** Upper bound on pending flows a `memoryFlowStore` holds at once. */
const MAX_PENDING_FLOWS = 1000

/**
 * In-memory flow store (tests, single-process servers). Entries are deleted on read.
 *
 * Bounded: a sign-in the user abandons at the provider is never `take`n, so each
 * `save` first drops flows older than the flow lifetime, and the store never holds
 * more than `MAX_PENDING_FLOWS` — the oldest is evicted first (Map order is
 * insertion order). An evicted flow simply fails its callback as `unknown_flow`.
 */
export function memoryFlowStore(): FlowStore {
  const m = new Map<string, PendingFlow>()
  return {
    save: (key, f) => {
      const cutoff = Date.now() - FLOW_TTL_MS
      for (const [k, v] of m) {
        if (v.createdAt >= cutoff) break // insertion order ≈ creation order
        m.delete(k)
      }
      while (m.size >= MAX_PENDING_FLOWS) m.delete(m.keys().next().value as string)
      m.set(key, f)
    },
    take: (key) => {
      const f = m.get(key) ?? null
      m.delete(key)
      return f
    },
  }
}
