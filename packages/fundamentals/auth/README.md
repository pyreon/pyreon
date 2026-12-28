# @pyreon/auth

> **Status: Experimental.** Outside the semver promise: the API may change in a minor release. See the [stability policy](https://pyreon.dev/docs/stability-and-direction).

Authentication primitives for Pyreon on Web Crypto + `fetch`, so the same code runs in the browser, Node, Bun and
workerd: OIDC / OAuth2 sign-in, ID-token verification, signed cookie sessions, TOTP and passkeys.

Tested against [`oidc-provider`](https://github.com/panva/node-oidc-provider), a certified OpenID Provider, run
in-process: discovery, PKCE + nonce, code exchange, ID-token verification, refresh and RP-initiated logout.

**Guide, with live demos you can break on purpose:** [pyreon.dev/docs/auth](https://pyreon.dev/docs/auth).

## Sign-in

```ts
import { useOidc } from '@pyreon/auth'

const auth = useOidc({
  issuer: 'https://accounts.google.com',
  clientId: 'app',
  redirectUri: 'https://app.example/callback',
  nativeRedirectUri: 'com.example.app:/oauth', // iOS + Android — see "Native"
})

auth.signIn() // → the provider; on /callback the page completes the sign-in itself
auth.status() // 'signedIn'
auth.claim('email') // a verified ID-token claim — never read identity from a raw token
```

`useOidc` is the same call on web, iOS and Android. On the web it keeps the pending sign-in in `sessionStorage` (a
browser sign-in is a full page load to the provider and back, so an in-memory store would be empty when the user
returns), and when the page that loads IS the redirect it completes the callback itself, removing the code from the
address bar and history first.

**A reload signs the web session out — on purpose.** The surface is the same on every target; where the session lives is
not. On iOS and Android the tokens are kept in the Keychain / Keystore and a relaunch is still signed in. In a browser
the tokens are held in memory only, so a reload or a new tab starts at `signedOut`. Persisting them to `localStorage` /
`sessionStorage` would hand the access and refresh tokens to any script that runs on the page, which turns one XSS bug
into a stolen long-lived session; there is deliberately no option for it. To stay signed in across reloads:

- call `auth.signIn()` when the app loads signed out — while the provider still has its own session, the round trip
  completes without a prompt; or
- keep the session on your server (a backend-for-frontend): complete the code exchange there and hand the browser a
  signed, `HttpOnly` cookie with `signSession` / `sessionCookie`, which page scripts cannot read. Bind each sign-in to
  the browser that started it — see "On a server" below.

Underneath is `createAuth`, which you can use directly — on a server, or to choose the flow store and navigation
yourself:

```ts
import { createAuth, google, sessionStorageFlowStore, withPreset } from '@pyreon/auth'

const auth = createAuth({
  issuer: google.issuer,
  client: withPreset(google, { clientId: 'app', redirectUri: 'https://app.example/cb' }),
  flows: sessionStorageFlowStore(), // a server uses a shared store — see "Running more than one instance"
  redirect: (url) => location.assign(url),
})
await auth.signIn() // → provider
await auth.handleCallback(location.href) // back on /cb
auth.claims()?.sub
```

`createAuth` verifies the ID token before reporting `signedIn`: signature against the provider's JWKS, `iss`, `aud`,
`exp` / `nbf`, and this sign-in's `nonce`. The key set is cached and re-fetched when a token names an unknown `kid`, so
provider key rotation needs no restart.

**An `openid` sign-in needs an ID token.** When `scope` includes `openid` (the default `openid profile email` and every
preset do) and the provider publishes a `jwks_uri`, a token response without an `id_token` fails the sign-in with
`missing_id_token` (OpenID Connect Core §3.1.3.3) and its tokens are revoked: without the ID token there is no verified
identity, and the nonce that ties the result to this browser was never checked. A deliberately plain OAuth 2.0 sign-in
still works — a `scope` without `openid`, or explicit metadata without a `jwks_uri` (`github`, `facebook`, `oauth2(…)`)
— and signs in with `claims()` null. Only EXPLICIT metadata can leave `jwks_uri` out: a discovered provider is OpenID
Connect, so a discovery document without `jwks_uri` (which OIDC Discovery §3 requires) fails with `no_jwks` before any
redirect — configure a plain OAuth 2.0 provider with `createAuth({ metadata: oauth2(issuer, authorize, token) })`, not
`issuer`. `useOidc` and the iOS / Android containers are discovery-only and support OpenID Connect providers only. If a provider you registered for OpenID Connect fails with `missing_id_token`, the
client is registered for plain OAuth at the provider: fix the registration, or drop `openid` from `scope`.

**Staying signed in.** `auth.expiresAt()` is when the access token expires (epoch ms). `await auth.refresh()` swaps in
fresh tokens; a refreshed ID token must name the same `sub`, so a refresh can never switch users, and a refresh can
never attach an identity to a session that signed in without one (`subject_changed`). A refresh response may omit the
ID token (OIDC Core §12.2): the verified claims and the logout hint stay, on web, iOS and Android, whatever the status
was before the refresh. Providers differ on
when they issue a refresh token: request `offline_access` in `scope`, and pass provider-specific parameters through
`client.authorizationParams` (Google: `{ access_type: 'offline', prompt: 'consent' }`). The parameters that carry the
flow's security (`state`, `nonce`, PKCE, `redirect_uri`, …) cannot be overridden there.

**Every request has a deadline.** Discovery, the key set, the code exchange, a refresh and a revocation each fail with
`timeout` when the provider has not answered — response body included — within `timeoutMs` (default 30 000 ms;
`createAuth({ timeoutMs })`, `useOidc({ timeoutMs })`, or `{ timeoutMs }` on the lower-level functions). `0` or
`Infinity` disables it, and so does any value above 2 147 483 647 ms (about 24.8 days, the largest delay a timer
supports — a longer one would fire at once). A negative number, `NaN` or a non-number throws `AuthError`
`invalid_timeout` when you pass it (at construction for `createAuth`, `useOidc` and `createJwksCache`). A provider or proxy that accepts the connection and stalls therefore fails the sign-in instead
of leaving it `signingIn`, and a stalled refresh fails instead of pinning every later `refresh()` to a promise that
never settles. You do not need to wrap `fetch` for this. On iOS and Android the default transports time out after 30 s
of silence and report the same `timeout` code.

**When a refresh fails.** If the provider cannot be reached, is too slow or is unavailable (`network_error`, `timeout`,
`provider_unavailable` for 429 / 5xx, `discovery_failed`, `jwks_failed`), the session is kept for a retry: `status()` is
`'error'` with that code, the refresh token stays (on iOS and Android the stored session stays too), and the next
`refresh()` sends a new request. Any other
failure (the refresh token refused or revoked, a bad ID token) ends the session. When the token endpoint answered but
the new ID token cannot be verified yet (key set unreachable), the new tokens — including a rotated refresh token — are
kept, so the retry never presents a spent one.

**A refresh timeout and rotating refresh tokens.** A `timeout` (like any dropped connection) does not say whether the
provider processed the refresh. If it did and it rotates refresh tokens with reuse detection (Auth0, Okta, Keycloak
with revoke-on-use), the token the session still holds is already spent: the retry presents it and the provider revokes
the whole token family, so the session ends with a refusal and the user signs in again. `@pyreon/auth` does not guess
here — retrying with the old token is the only option the client has, and it is the same for a connection lost after
the request was sent. For a provider that is slow AND rotates, raise `timeoutMs` well above its worst response time
rather than lowering it.

**Redirect URIs are checked when you configure them.** A redirect URI the matcher would refuse (a non-ASCII host —
write it in punycode — a percent-encoded dot, a backslash or whitespace) throws in `createAuth` and fails
`beginAuthorization` (`invalid_redirect_uri`); natively the container starts in `error` with that code, and the
compiler refuses it. A callback whose URL the matcher refuses never matches.

**Signing out.** `auth.signOut()` clears the local session at once and, when the provider advertises a
`revocation_endpoint`, revokes the refresh and access tokens there (RFC 7009), so a copied token stops working. It
returns a promise of `{ revoked, error }`: a revocation the provider refuses or cannot be reached for still signs out
locally, and `error` says why (`revocation_failed`, `provider_unavailable`, `network_error`). Pass
`revokeTokens: false` to skip it. The provider session itself survives, so the next sign-in completes without a prompt;
`auth.signOut({ endProviderSession: true, postLogoutRedirectUri })` also sends the user to the provider's
`end_session_endpoint` with an `id_token_hint`, after the revocation (which waits at most 5 s). Native sign-out
revokes the same way (always, when advertised) and signs out every other live container over the same stored session (same client, issuer and secure store — a session is defined by where it is persisted; instances over different stores are separate sessions),
revoking every token any of them or the stored record holds. A sign-in of this client that is still in the system
browser ends in the app, also in a container that is not signed in yet: an answer that comes later is not used, and one
that comes through `handleCallback()` is refused with `unknown_flow`, also when the app was started again in between.
`revoked` covers the tokens held when `signOut()` was called; a sign-in or refresh still in flight is not
covered: its token response, when it arrives, is discarded and revoked in the background (best effort, not reported).

**On a server (backend-for-frontend)**, two things are yours to supply: a `FlowStore` all instances share, and a
**browser binding**. The `state` travels in the callback URL, so on its own it cannot say which browser started the
sign-in: an attacker could start one, finish it at the provider as themselves and send the callback URL to a victim,
who would then be signed in to the attacker's account (login CSRF; PKCE does not help, the verifier is on your server).
`createFlowBinding(cookieHeader)` returns a random value and the `Set-Cookie` header (`__Host-`, HttpOnly, 10 minutes)
to send with the redirect; on the callback, `readFlowBinding(cookieHeader)` reads it back. `createAuth` refuses to start
without a binding unless the store is tab-scoped (`sessionStorageFlowStore`), and `useOidc` supplies one itself.

```ts
import { createAuth, createFlowBinding, memoryFlowStore, readFlowBinding } from '@pyreon/auth'

const config = {
  issuer: 'https://accounts.example.com',
  client: { clientId: 'bff', redirectUri: 'https://app.example.com/auth/callback' },
  flows: memoryFlowStore(), // a shared store (Redis GETDEL) with several instances
}

// GET /login
const binding = createFlowBinding(req.headers.get('cookie'))
let location = '/'
await createAuth({ ...config, binding: binding.value, redirect: (url) => (location = url) }).signIn()
// → 302 to `location`, with Set-Cookie: binding.setCookie

// GET /auth/callback
const auth = createAuth({ ...config, binding: readFlowBinding(req.headers.get('cookie')), redirect: () => {} })
// The request's PATH and query (Node's req.url), resolved against the configured redirect origin.
// Behind a TLS-terminating proxy the absolute request URL is the internal one and is refused.
await auth.handleCallback(req.url) // a callback opened in another browser fails with unbound_flow / unknown_flow
```

**One redirect URI per provider.** Most providers send no `iss` on the redirect, so the redirect URI is what says which
provider answered. With a shared one, a malicious or compromised provider you also offer could bounce the user to an
honest one and receive its code and your PKCE verifier (the OAuth mix-up attack, RFC 9700 §4.4). Instances are
registered process-wide by redirect URI: two providers may share one only if both send RFC 9207 `iss` — a provider known
not to is refused at construction (explicit metadata) or at sign-in (`redirect_shared`), and every callback on a shared
URI must carry `iss`. `auth.dispose()` releases a claim: `useOidc` does it on unmount on the web, the iOS container on
deinit, and `rememberPyreonOidcAuth` when it leaves the composition on Android; a disposed instance that signs in again
registers again. Use `/auth/callback/github`,
`/auth/callback/google`, … — and on iOS / Android one `nativeRedirectUri` per provider (`com.example.app:/oauth/google`):
the compiler and the native runtime apply the same rule.

**Hot reload and tests.** The registry lives as long as the page or process. A module-level `createAuth` whose issuer
you edit during hot module replacement keeps its old claim until a full reload. In your own tests, call `auth.dispose()`
for every instance a test creates (the registry's reset is internal), or give each test its own redirect URI.

The lower-level steps are exported too (`discover`, `beginAuthorization`, `parseCallback`, `exchangeCode`,
`refreshTokens`, `endSessionUrl`, `verifyIdToken`, `createJwksCache`) for server-side flows; `beginAuthorization` and
`parseCallback` take the browser binding.

## Sign-out clears the app

In a browser `signOut()` forgets the tokens at once and then runs `resetScope('user')` (from `@pyreon/reactivity`): stores, queries, storage and the rest of the user's state in every Pyreon package. The other open tabs of the app start over. Await it, then navigate. If something cannot be cleared it rejects, after everything else ran, and loads the page again as a document.

```ts
await auth.signOut()
await router.replace('/login')
```

With `endProviderSession: true` the redirect to the provider comes last. When a session ends by itself (a refresh the provider refuses), call `resetScope('user')` where you send the visitor to sign in.

## Secure defaults

S256-only PKCE, `state` + `nonce`, pending flows bound to the client, redirect URI and browser that started them
(login CSRF), one redirect URI per provider and the callback checked against it plus the RFC 9207 `iss` check (OAuth
mix-up), https-only discovery with issuer equality and https on every
advertised endpoint (loopback http is allowed for local development), single-use flows that expire after 10 minutes,
ID tokens limited to RS256 / ES256 with `crit` headers and other token types (`typ`, `events`) refused, `azp` and `iat` checked, `key_ops` honoured and RSA keys
under 2048 bits ignored, one refresh in flight per session, cookies `__Host-` + HttpOnly + Secure + SameSite=Lax,
passkey ceremonies from a cross-origin iframe refused unless `allowCrossOrigin`, and a guard whose `returnTo` only
accepts paths that stay on the same origin under the URL parser. Not offered, on purpose: the implicit flow, the
password grant, PKCE `plain`.

## Production checklist

These are not defaults because they need storage or policy only the app has.

- **Throttle every guessable check.** A 6-digit TOTP code is brute-forceable without a limit. Wrap `verifyTotp`,
  `verifyAssertion` and any password check in an attempt limiter, keyed by account (and by IP for unauthenticated
  endpoints), and `reset` it on success:

  ```ts
  const limiter = createAttemptLimiter({ max: 5, windowMs: 15 * 60_000 })
  const gate = limiter.attempt(user.id)
  if (!gate.allowed) return tooManyRequests(gate.retryAfterMs)
  const r = await verifyTotp(user.totpSecret, code, { lastUsedStep: user.lastTotpStep })
  if (!r.ok || !(await claimTotpStep(user.id, r.step))) return wrongCode()
  limiter.reset(user.id)
  ```

  `claimTotpStep` makes a code single-use with one conditional write, and is true when it changed a row:
  `UPDATE users SET last_totp_step = :step WHERE id = :id AND (last_totp_step IS NULL OR last_totp_step < :step)`.

  `createAttemptLimiter` is per process and bounded by `maxKeys`. A full table never frees a key that is at its limit
  (that would hand it a fresh budget): it drops an expired window, else the least-used active one, and when every
  slot is at its limit it refuses the new key instead. Size `maxKeys` above the keys legitimately active in one
  window. With several instances, keep the same counters in a shared store.
- **Make sessions revocable.** A signed cookie is valid until it expires. Every session carries a `jti`; pass
  `isRevoked` to `verifySession` and keep revoked ids (logout everywhere, a stolen device) until their `exp`.
- **Bind server-side sign-ins to the browser** with `createFlowBinding` / `readFlowBinding` (see "On a server").
- **Running more than one instance.** `memoryFlowStore` holds pending sign-ins in one process, so a callback that
  lands on a different instance fails with `unknown_flow`. Implement `FlowStore` over a shared store; `take` must
  read and delete atomically, and entries can expire after 10 minutes (the flow lifetime).
- **Keep the passkey `signCount`.** Pass the stored count to `verifyAssertion`, and raise it to the returned one with a
  conditional write (`… SET sign_count = :next WHERE id = :id AND (sign_count IS NULL OR sign_count < :next)`); refuse
  the sign-in when no row changed. A counter that does not increase signals a cloned authenticator. Synced passkeys
  always send 0: skip the write when the returned count is 0, which `verifyAssertion` accepts only while the stored one
  is 0.

## Passkeys

`verifyRegistration` (`none` attestation) and `verifyAssertion` support ES256 (P-256) and RS256 (RSA ≥ 2048 bits, which
Windows Hello uses). The stored key's type decides the algorithm, never the incoming assertion. Request both from the
browser: `pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }]`.

## Native (iOS / Android)

`useOidc` is the shared-source entry point. On iOS and Android the compiler lowers it to the native session container
`PyreonOidcAuth`, which runs the same flow as the web natively: discovery, S256 PKCE with state and nonce, the system
browser, the code exchange, ID-token verification against the provider's keys (RS256 / ES256), refresh, and provider
logout. The session lives in the Keychain / Keystore (via `@pyreon/storage`), so the app is still signed in after a
relaunch, and an expired session with a refresh token refreshes itself on launch. The web keeps tokens in memory only
and is signed out after a reload — see "A reload signs the web session out" above.

```tsx
import { useOidc } from '@pyreon/auth'

const auth = useOidc({
  issuer: 'https://accounts.example.com',
  clientId: 'app',
  redirectUri: 'https://app.example.com/callback', // web
  nativeRedirectUri: 'com.example.app:/oauth', // iOS + Android
  scope: 'openid profile email offline_access',
})
// <Button onPress={() => auth.signIn()}>Sign in</Button>
// <Text>{auth.isAuthenticated() ? auth.claim('email') : auth.status()}</Text>
```

**A restored session that has expired** is `signingIn` until its refresh completes: on iOS the refresh starts when the
view appears (`.onAppear { auth.start() }`, emitted by the compiler) or on the first read of `accessToken`, on Android
when the container enters the composition. `accessToken` never returns an expired token, on any target
(`useOidc().accessToken()` on the web, `accessToken` on iOS and Android): it is null once `expiresAt` has passed, until a
refresh lands. The web's lower-level `createAuth().tokens()` is the raw token response and is not gated. In hand-written
Swift or Kotlin, `freshAccessToken()` returns a token refreshed first when needed (Swift: `await`; Kotlin: blocking, and
it throws on the Android main thread). Refreshes are shared PROCESS-WIDE per stored session, adopt only the same
user's stored session, and never sign a signed-out instance back in.

Every member reads the same on all three targets, and the strings match: `status()` is `signedOut` / `signingIn` /
`signedIn` / `error`, and `error()` is the same code everywhere (`network_error`, `bad_nonce`, `cancelled`, …). Options
must be static (literals or module-level consts) because native bakes them in; anything else is reported by name and
nothing is emitted.

**Per-platform setup.**

- **iOS** — nothing. Sign-in runs in `ASWebAuthenticationSession`, which hands the redirect straight back. Register
  `nativeRedirectUri` with the provider; an https redirect is matched as a universal link on iOS 17.4+.
- **One `nativeRedirectUri` per provider** — `com.example.app:/oauth/google`, `com.example.app:/oauth/github`, not one
  shared `com.example.app:/oauth`: the OAuth mix-up attack above works on native too. The compiler warns about two issuers on
  one `nativeRedirectUri` in a file; the native runtime refuses to sign in on a shared one unless the provider sends
  `iss`, and then requires it on the callback.
- **Android** — declare the two activities in `AndroidManifest.xml` (sources are wired, not an AAR, so there is no
  library manifest to merge), with your redirect's scheme:

  ```xml
  <activity android:name="com.pyreon.runtime.PyreonAuthActivity" android:exported="false"
      android:launchMode="singleTask" android:theme="@android:style/Theme.Translucent.NoTitleBar" />
  <activity android:name="com.pyreon.runtime.PyreonAuthRedirectActivity" android:exported="true">
    <intent-filter>
      <action android:name="android.intent.action.VIEW" />
      <category android:name="android.intent.category.DEFAULT" />
      <category android:name="android.intent.category.BROWSABLE" />
      <data android:scheme="com.example.app" />
    </intent-filter>
  </activity>
  ```

  Sign-in opens a Custom Tab when the browser supports it (no `androidx.browser` dependency), and returning to the app
  without finishing is reported as `cancelled` rather than leaving sign-in hanging.

  `PyreonAuthRedirectActivity` has to be exported, so any installed app can start it. It forwards only the answer to
  the sign-in in flight — the same redirect target and that request's `state` — and drops anything else, so another
  app can neither cancel nor feed a sign-in. (A provider error sent without the `state` is dropped too; the user's
  return to the app then reports `cancelled`.) What it cannot stop is another app that registers the same custom
  scheme and receives the real redirect instead; PKCE then keeps the code useless to it, but the sign-in fails.
  **Prefer an App Link**: an `https` `nativeRedirectUri` on a domain you control, verified with
  `/.well-known/assetlinks.json` (your package name and signing-certificate SHA-256), and an intent filter with
  `android:autoVerify="true"` — only your app can then receive the redirect:

  ```xml
  <activity android:name="com.pyreon.runtime.PyreonAuthRedirectActivity" android:exported="true">
    <intent-filter android:autoVerify="true">
      <action android:name="android.intent.action.VIEW" />
      <category android:name="android.intent.category.DEFAULT" />
      <category android:name="android.intent.category.BROWSABLE" />
      <data android:scheme="https" android:host="app.example.com" android:path="/oauth/android" />
    </intent-filter>
  </activity>
  ```

  Check the verification with `adb shell pm get-app-links <your.package>` (the host must read `verified`); an
  unverified App Link falls back to a chooser, which is no better than a custom scheme.

**Parity is tested, not assumed.** `native/tests/vectors.json` is one answer sheet of signed ID tokens — valid ones and
every rejection the verifier makes — that the web, Swift and Kotlin verifiers must all agree on, error code for error
code. The native containers run end to end in the smoke tests against an in-process provider that enforces PKCE and
the nonce.

**Native sign-in is unverified on a device against a real provider.** The native sources are built in CI against
the iOS and Android SDKs (the `native-tasks` app, which uses `useOidc`), and on a simulator and an emulator its sign-in
panel is driven to the `network_error` path (an unreachable issuer). A complete sign-in through the system browser, a
real provider and the redirect back into the app has not been run on a device. Test your provider on your devices
before you rely on it.

**What stays web/server.** The lower-level API — `createAuth`, `discover`, `exchangeCode`, sessions, TOTP, passkeys,
the route guard — is web or server code. Native apps hold one session per `useOidc` call: create it once at the root
and pass it down.

## Security notes and known limits

`@pyreon/auth` is **Experimental**: its API may change in a minor release.

### Do these before you ship

- **One redirect URI per provider.** This is the only complete defence against OAuth mix-up: the check in the running app sees only providers alive together in one process (not per-request servers, separate workers, or a page that builds only the chosen provider), and the compiler warns one file at a time.
- **Android: use a verified App Link, not a custom scheme.** Another installed app can claim the scheme and receive the redirect; PKCE is then the only defence. See the Android setup above.
- **iOS and Android: test sign-in on a device with your provider.** Native sign-in has never completed against a real provider. CI compiles it and runs the `native-tasks` app on a simulator and an emulator, only as far as `network_error`.
- **Keep the authorization URL out of logs and analytics.** A leaked authorization request still allows login CSRF. Pushed authorization requests (PAR) are not offered.
- **On a server, pass the public callback path or URL, and develop over HTTPS.** Use `https()` from `@pyreon/zero/server`: Safari does not set the `__Host-` binding cookie on `http://localhost`, so the sign-in fails with `unbound_flow`. Do not use `response_mode=form_post`; it is not supported.
- **Write redirect URIs in ASCII.** Use the punycode host, with no `%2e`, backslash or whitespace.
- **Request `openid` when you need to know who the user is.** A plain OAuth 2.0 sign-in (GitHub, Facebook, or a `scope` without `openid`) has no verified identity, and a refresh cannot add one.
- **Keep access and refresh tokens short-lived if your provider has no `revocation_endpoint`.** Sign-out can revoke tokens (RFC 7009) only when the provider advertises one; without it, both stay valid after sign-out until they expire.
- **Handle a failed refresh by its code.** `network_error`, `timeout`, `provider_unavailable`, `discovery_failed` and `jwks_failed` keep the session: call `refresh()` again. Any other refresh error ends it: ask for a new sign-in. A relaunch helps only on iOS and Android; a web reload signs out.
- **Be ready to ask for a new sign-in after a lost refresh.** If the response to a rotating refresh is lost in transit, the new refresh token is lost with it, and a provider with reuse detection may revoke the whole family.
- **Move TOTP secrets under 128 bits to new ones.** Secrets of 80 to 127 bits throw unless you pass `allowShortSecret: true`; shorter ones always throw. `verifyTotpWithMigration(secret, code, { lastUsedStep })` checks the old secret and returns a 160-bit `reEnrol`. Claim the matched step as in the production checklist above, and replace the stored secret only after `verifyTotp(reEnrol, code)` succeeds.
- **iOS: sign out on the first launch if a reinstall must start signed out.** Keychain items survive an uninstall and reinstall of the app.
- **Give a custom `PyreonAuthTransport` its own deadline.** `timeoutMs` is web-only, and a custom transport has only the deadline it sets itself.
- **Install 0.56.0 or later.** Up to 0.55, an encrypted backup could move the iOS session to another device; 0.56 re-protects a stored session the next time it is read. 0.54.0 also has no npm provenance.

### Good to know

- **iOS and Android request deadlines are per read, not total.** The default transports time out after 30 s without data, so a response that trickles in can take longer.
- **The iOS session stays on the device.** After a restore or transfer to a new device the user signs in again. It is stored with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, so a background refresh works while the device is locked, after the first unlock. To let it move with an encrypted backup, pass `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (a string literal; any `useSecureStorage` class is accepted), or in Swift `store: KeychainSecureBackend(service: "com.pyreon.auth", accessibility: .afterFirstUnlock)`. Android always keeps the session on the device; the web ignores the option.
- **Native sign-out reaches one process.** It signs out every live container over the same stored session (same client, issuer and secure store; different stores are separate sessions). Another process, such as an app extension sharing the Keychain, keeps its in-memory session until it next reads the store.
- **Two plain OAuth 2.0 sessions in one app cannot be told apart**, so native instances never adopt each other's refresh of one.
- **Native: `handleCallback` refuses a callback for another provider's sign-in**, and that sign-in stays pending.
- **Android: the exported `PyreonAuthRedirectActivity` forwards only the answer to the sign-in in flight**, so other apps cannot cancel or feed one.
- **Callback parameters are read by one rule on every target**, that of `URLSearchParams`: a repeated parameter means its first value, a bad `%` escape stays literal, and bytes that are not UTF-8 become U+FFFD.

MIT
