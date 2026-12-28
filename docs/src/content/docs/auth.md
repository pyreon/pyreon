---
title: Auth
description: Sign-in with OpenID Connect on web, iOS and Android from one call — plus ID-token verification, signed sessions, TOTP, passkeys and route guards, secure by default
---

<ProductPitch id="auth" />

<LiveDemo id="auth" />

`@pyreon/auth` is authentication for Pyreon apps, built on Web Crypto and `fetch` so the same code runs in the browser, Node, Bun and Cloudflare workerd. Its centre is `useOidc` — a reactive OpenID Connect sign-in that is **one call on web, iOS and Android**. Around it sit the pieces a real product needs: ID-token verification, signed cookie sessions, two-factor codes (TOTP), passkeys, attempt limiting and an open-redirect-proof route guard.

<PackageBadge name="@pyreon/auth" href="/docs/auth" />

Everything is secure by default — S256 PKCE, `state` and `nonce`, the RFC 9207 issuer check, https-only endpoints, single-use ten-minute flows, RS256/ES256 only — and tested against [`oidc-provider`](https://github.com/panva/node-oidc-provider), a certified OpenID Provider.

## Installation

:::warning
`@pyreon/auth` is **Experimental**: its API may change in a minor release (see the [stability policy](/docs/stability-and-direction)). It has been on npm since 0.54.0 and is versioned with the rest of Pyreon.
:::

:::code-group

```bash [npm]
npm install @pyreon/auth
```

```bash [bun]
bun add @pyreon/auth
```

```bash [pnpm]
pnpm add @pyreon/auth
```

```bash [yarn]
yarn add @pyreon/auth
```

:::

Peer dependencies: `@pyreon/reactivity`. Native apps also need `@pyreon/storage`, which holds the session in the Keychain / Keystore (scaffolded multiplatform apps already have it).

## Quick start

Register your app with the identity provider (Google, Microsoft Entra, Keycloak, Auth0, Okta, Zitadel, …) as a **public client** using the **authorization code** flow, and give it a redirect URI that is a page of your app. Then:

```tsx
// @check
import { useOidc } from '@pyreon/auth'
import { Show } from '@pyreon/core'

const auth = useOidc({
  issuer: 'https://accounts.google.com',
  clientId: 'your-client-id.apps.googleusercontent.com',
  redirectUri: 'https://app.example.com/callback',
})

export function Account() {
  return (
    <Show when={() => auth.isAuthenticated()} fallback={<button onClick={() => auth.signIn()}>Sign in</button>}>
      <p>Signed in as {() => auth.claim('email')}</p>
      <button onClick={() => auth.signOut()}>Sign out</button>
    </Show>
  )
}
```

That is the whole integration on the web. `signIn()` sends the browser to the provider; when the provider sends the user back to `/callback`, `useOidc` notices that the page that loaded **is** the redirect, removes the code from the address bar and history, and completes the sign-in itself. There is no callback handler to write.

Try it — this is the real `useOidc` against a provider running inside the page. Switch the provider into one of its misbehaving modes and sign in again to watch the check that stops it:

<Example file="./examples/auth/oidc-sign-in" title="useOidc — a full sign-in, verified end to end" />

:::tip[Call it once]
Each `useOidc` call is its own session. Create it at the app root (a module-level `const`, as above, or in your root component) and pass `auth` down or provide it through context. Two calls are two independent sessions.
:::

## What happens when you sign in

Understanding the round trip makes every option and error below obvious.

1. **Discovery.** The first call fetches `<issuer>/.well-known/openid-configuration` and checks that the document names the same issuer and that every endpoint in it is https.
2. **The authorization request.** `signIn()` generates three single-use secrets — `state` (ties the redirect to this tab), `nonce` (ties the ID token to this sign-in) and a PKCE `code_verifier` (proves the app that started the flow is the one finishing it) — stores them as a *pending flow*, and navigates to the provider with the S256 challenge of the verifier.
3. **The user signs in at the provider**, which never shares the password with your app.
4. **The redirect.** The provider sends the browser back to `redirectUri` with a short-lived `code`, the `state` and (RFC 9207) its `iss`. `useOidc` scrubs these from the URL first, then looks up the pending flow under a key made of the `state`, this provider, this client, this redirect URI and this browser — an unknown, reused or foreign `state` finds nothing — and checks that the callback arrived at the flow's own redirect URI and that `iss` (when the provider sends it) is the issuer. Giving every provider its own redirect URI is what stops the IdP mix-up attack for providers that send no `iss` (GitHub, Facebook and many others), so two providers may share one only if both send `iss` — see "One redirect URI per provider".
5. **The code exchange.** The app posts the `code` with the PKCE verifier to the token endpoint and receives an access token, an ID token and (if you asked for `offline_access`) a refresh token.
6. **ID-token verification.** Before anything reads as signed in, the ID token's signature is verified against the keys the provider publishes, and `iss`, `aud`, `azp`, `exp`, `nbf`, `sub` and **this flow's `nonce`** are checked. Only then does `status()` become `signedIn`. A token response with no ID token at all fails the sign-in with `missing_id_token` ([OpenID Connect Core §3.1.3.3](https://openid.net/specs/openid-connect-core-1_0.html#TokenResponseValidation)): without it there is no verified identity and the nonce was never checked. This applies whenever `scope` includes `openid` (the default) and the provider publishes signing keys; a deliberately plain OAuth 2.0 sign-in — a `scope` without `openid`, or explicit `github` / `facebook` / `oauth2(…)` metadata — completes without one and `claims()` stays `null`. A discovered provider is always OpenID Connect: discovery (step 1) refuses a document without `jwks_uri` with `no_jwks` ([OIDC Discovery §3](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderMetadata) requires it), so the provider's own document can never waive the ID token.

Every request to the provider in these steps (discovery, the key set, the code exchange — and later each refresh and revocation) has a deadline: it fails with `timeout` if the provider has not answered, body included, within `timeoutMs` (default 30 000 ms; `useOidc({ timeoutMs })` / `createAuth({ timeoutMs })`). `0`, `Infinity` or any value above 2 147 483 647 ms (about 24.8 days, the largest delay a timer supports) disables it; a negative number, `NaN` or a non-number throws `invalid_timeout` when you configure it. A provider that accepts the connection and then stalls fails the sign-in instead of leaving it `signingIn` forever. On iOS and Android the default transports time out after 30 s without data and report the same code.

The pending flow is single-use and expires after ten minutes. On the web it lives in `sessionStorage`, which is per-tab and survives the full-page round trip to the provider; native apps keep it in the Keychain (iOS) or an Android Keystore-encrypted store, so a sign-in survives the app being killed while the system browser is open.

PKCE in one picture — the verifier never leaves the app, only its hash goes to the provider:

<Example file="./examples/auth/pkce-explorer" title="PKCE — verifier and S256 challenge" />

## Reading the session

Every member of the result is a reactive read. Use it in JSX, `computed`, or `effect`, exactly like a signal:

| Member | Returns | Notes |
| --- | --- | --- |
| `status()` | `'signedOut' \| 'signingIn' \| 'signedIn' \| 'error'` | The same strings on web, iOS and Android, so `auth.status() === 'signedIn'` is portable. |
| `pending()` | `boolean` | `status() === 'signingIn'`. On the web only: a native build names it and asks for the comparison, which works on every target. |
| `isAuthenticated()` | `boolean` | `status() === 'signedIn'`. |
| `subject()` | `string \| null` | The verified `sub` — the stable user id to key your data by. |
| `claim(name)` | `string \| null` | A verified **string** claim of the ID token: `email`, `name`, `picture`, `preferred_username`, … |
| `accessToken()` | `string \| null` | Send it to **your API** as `Authorization: Bearer …`. Never use it as proof of identity in the client. |
| `expiresAt()` | `number \| null` | When the access token expires, epoch milliseconds. |
| `error()` | `string \| undefined` | The last failure's code — see [Errors](#errors). Cleared by the next successful step. |
| `signIn()` | `Promise<void>` | Web: navigates to the provider. Native: opens the system browser. |
| `refresh()` | `Promise<void>` | Swap the refresh token for fresh tokens. |
| `signOut(opts?)` | `Promise<{ revoked, error }>` | Local sign-out (immediate) with RFC 7009 token revocation when the provider advertises it, or provider sign-out too with `{ endProviderSession: true }`. In a browser it also ends a sign-in of this tab that is still at the provider. |
| `handleCallback(url)` | `Promise<void>` | Complete a sign-in from a redirect URL. `useOidc` already calls this on the redirect page. |

:::warning[Identity comes from claims, never from a raw token]
`claim()` and `subject()` only ever return values from an ID token whose signature and nonce were verified. Do not decode `accessToken()` (or a raw ID token) in the client to find out who the user is — an access token is opaque to the client by design, and a decoded-but-unverified token is attacker-controlled input.
:::

## Calling your API

There are two ways to attach the token. Use the first in code that also runs on iOS and Android; the second is a web and server convenience.

**Portable — web, iOS and Android.** Build the header inside a `useQuery` `queryFn`, and put the user in the `queryKey`:

```tsx
// @check
import { useOidc } from '@pyreon/auth'
import { Text } from '@pyreon/primitives'
import { useQuery } from '@pyreon/query'

type Me = { name: string; email: string }

export function Account() {
  const auth = useOidc({
    issuer: 'https://accounts.example.com',
    clientId: 'app',
    redirectUri: 'https://app.example.com/callback',
    nativeRedirectUri: 'com.example.app:/oauth',
  })
  const me = useQuery<Me>(() => ({
    queryKey: ['me', auth.subject() ?? 'anonymous'],
    queryFn: () =>
      fetch('https://api.example.com/me', {
        headers: { authorization: `Bearer ${auth.accessToken() ?? ''}` },
      }).then((r) => r.json()),
    enabled: auth.isAuthenticated(),
  }))
  return <Text>{me.data()?.name ?? auth.status()}</Text>
}
```

- **The header is built in `queryFn`,** which runs on every fetch, so each request carries the token that is current then, including after a refresh.
- **The user is in the key,** so signing in or switching accounts refetches with the new token instead of serving the previous user's cached response.
- **The token has a fallback (`?? ''`).** `accessToken()` is `null` while signed out. The compiler refuses a header value that may be `null` and names this fix, because native headers cannot be optional and the web would send the literal text `null`.

The same source compiles to iOS and Android unchanged: the header is evaluated on the device each time the request is built. To reuse it, factor the query into a custom hook in the same file — `function useMe(auth: ReturnType<typeof useOidc>) { return useQuery(…) }`, called as `const me = useMe(auth)`. Natively the compiler inlines it into the calling component, so its state is that component's state; see [custom hooks](/docs/pmtc-supported-typescript#custom-hooks-same-file) for the shapes it accepts.

**Web and server — `@pyreon/http` middleware.** With an `@pyreon/http` client, attach the token with the `bearer` middleware and let `refresh` renew an expired session once on a `401`:

```ts
// @check
import { useOidc } from '@pyreon/auth'
import { createHttp } from '@pyreon/http'
import { bearer, refresh } from '@pyreon/http/middleware'

const auth = useOidc({
  issuer: 'https://accounts.example.com',
  clientId: 'app',
  redirectUri: 'https://app.example.com/callback',
  scope: 'openid profile email offline_access',
})

export const api = createHttp({
  baseUrl: 'https://api.example.com',
  use: [
    bearer(() => auth.accessToken()),
    refresh({
      refresh: async () => {
        await auth.refresh()
        return auth.isAuthenticated() // false = give up; the user must sign in again
      },
    }),
  ],
})
```

`bearer` only attaches the token to requests that stay on `baseUrl`'s origin, so a stray absolute URL to a third party never receives it. It has no native lowering: on iOS and Android `useOidc` lives inside a component, so a module-level client has no session in scope. Use the portable form there.

On the server, validate the access token as your provider documents (a JWT access token against the provider's JWKS, or token introspection). If your provider issues ID tokens to your backend, `verifyIdToken` does the full check — see [Server-side flows](#server-side-flows).

## Staying signed in

`auth.refresh()` exchanges the refresh token for new tokens. Two rules make it safe:

- **A refresh can never switch users.** If the provider returns a new ID token, it must verify and name the same `sub`; otherwise the session is cleared with `subject_changed`. A refresh can confirm an identity but never introduce one: an ID token on the refresh of a session that signed in without one also ends it with `subject_changed` — decided before the token is verified, so the outcome is the same whether or not the key set is reachable. A refresh response may omit the ID token ([OIDC Core §12.2](https://openid.net/specs/openid-connect-core-1_0.html#RefreshTokenResponse)) — the verified claims and the logout hint are kept, on every target and whatever the status before the refresh (after an earlier error, or after a relaunch with an expired access token).
- **Rotation is handled.** When the provider rotates the refresh token, the new one is kept; when it does not, the old one is reused.

Providers differ on when they issue a refresh token:

| Provider | What to pass |
| --- | --- |
| Most OIDC providers (Keycloak, Auth0, Okta, Zitadel, Entra) | `scope: 'openid profile email offline_access'` |
| Google | `authorizationParams: { access_type: 'offline', prompt: 'consent' }` |

A typical pattern refreshes a minute before expiry:

```ts
// @check
import { useOidc } from '@pyreon/auth'
import { effect, onCleanup } from '@pyreon/reactivity'

const auth = useOidc({
  issuer: 'https://accounts.example.com',
  clientId: 'app',
  redirectUri: 'https://app.example.com/callback',
  scope: 'openid profile email offline_access',
})

effect(() => {
  const at = auth.expiresAt()
  if (at === null) return
  const id = setTimeout(() => void auth.refresh(), Math.max(0, at - Date.now() - 60_000))
  onCleanup(() => clearTimeout(id))
})
```

On iOS and Android you rarely need this: the native session is restored from the Keychain / Keystore on launch, and an expired session that has a refresh token refreshes itself.

**A reload signs the web session out, on purpose.** In a browser the tokens live in memory only, so a reload or a new tab starts at `signedOut`; native keeps them in the Keychain / Keystore. Writing them to `localStorage` / `sessionStorage` would hand the access and refresh tokens to any script on the page, so one XSS bug becomes a stolen long-lived session — there is no option for it. To stay signed in across reloads, call `auth.signIn()` when the app loads signed out (it completes without a prompt while the provider still has its session), or keep the session on your server and give the browser an `HttpOnly` cookie from `signSession` / `sessionCookie`.

### When a refresh fails

If the provider cannot be reached, is too slow or is unavailable (`network_error`, `timeout`, `provider_unavailable` for 429 / 5xx, `discovery_failed`, `jwks_failed`), the session is kept for a retry: `status()` is `'error'` with that code, the refresh token stays (on iOS and Android the stored session stays too, so an offline launch does not sign the user out), and the next `refresh()` sends a new request — a stalled one never pins later calls, because it times out after `timeoutMs`. Any other failure — the refresh token refused or revoked, a bad ID token — ends the session. When the token endpoint answered but the new ID token cannot be verified yet (the key set unreachable), the new tokens, including a rotated refresh token, are kept, so the retry never presents a spent one.

One case the client cannot settle: a refresh that times out (or whose connection drops after the request was sent) may already have been processed by the provider. A provider that rotates refresh tokens with reuse detection (Auth0, Okta, Keycloak with revoke-on-use) has then spent the token the session still holds, so the retry presents it and the provider revokes the whole token family — the session ends and the user signs in again. Retrying with the held token is the only option a client has, so `@pyreon/auth` does not try to be clever here; for a provider that is slow and rotates, raise `timeoutMs` well above its worst response time instead of lowering it.

`accessToken` never returns an expired token on any target (`useOidc().accessToken()` on the web, `accessToken` on iOS and Android): it is `null` once `expiresAt` has passed, until a refresh lands; the web's raw `createAuth().tokens()` is not gated. On iOS and Android a restored session whose access token has expired is `signingIn` until its refresh completes. The refresh starts when the screen appears (iOS: the compiler emits `.onAppear { auth.start() }`; Android: when the container enters the composition) or on the first `accessToken` read on iOS. Hand-written Swift or Kotlin can call `freshAccessToken()` to get a token refreshed first when needed (Swift: `await`; Kotlin: blocking, and it throws on the Android main thread). On iOS, reads of an expired token start at most one automatic refresh per 30 seconds.

## Signing out

There are two different things a user can mean by "sign out", and they are different calls:

```ts
auth.signOut() // forget the session in THIS app
auth.signOut({ endProviderSession: true }) // also end the session at the provider
```

In a browser both also clear what the app itself knows of the user: stores, queries, storage, requests in flight, in every Pyreon package and every open tab ([Signing out](/docs/guides/signing-out) says how). Await the call, then navigate. A `signIn()` right after it needs no `await`: it waits until the page is cleared, also after `resetScope('user')` or the `signOut()` of another provider. A sign-in of the same tab that is still at the provider ends as well: its answer, for example after "Back", a sign-out and "Forward", is refused with `unknown_flow`. The tab remembers the sign-out in `sessionStorage`; where a browser refuses that, only the page of the sign-out knows. When something could not be cleared, it rejects and loads the page again, which leaves that behind. When a session ends by itself, because the provider refuses a refresh, call `resetScope('user')` (from `@pyreon/reactivity`) where you send the visitor to sign in.

Either way the session is cleared at once and, when the provider advertises a `revocation_endpoint`, its refresh and access tokens are revoked there (RFC 7009), so a copied token stops working. The call resolves to `{ revoked, error }`: a revocation the provider refuses or cannot be reached for still signs out locally, and `error` says why. Pass `revokeTokens: false` to skip it. On iOS and Android sign-out revokes the same way (always, when advertised) and also signs out every other live container over the same stored session (same client, issuer and secure store — a session is defined by where it is persisted; instances over different stores are separate sessions), revoking every token any of them or the stored record holds. A sign-in of this client that is still in the system browser ends in the app, also in a container that is not signed in yet: an answer that comes later is not used, and one that comes through `handleCallback()` is refused with `unknown_flow`, also when the app was started again in between. `revoked` covers the tokens held when `signOut()` was called; a sign-in or refresh still in flight is not covered: its token response, when it arrives, is discarded and revoked in the background (best effort, not reported).

A local sign-out leaves the provider's own session intact, so the next `signIn()` usually completes **without a password prompt** — the provider still remembers the user. That is right for "switch back later" and wrong for a shared computer. `endProviderSession: true` sends the user to the provider's `end_session_endpoint` (OpenID Connect RP-Initiated Logout) with an `id_token_hint` — after the revocation, which waits at most 5 s — and the provider sends them back to `postLogoutRedirectUri` if you registered one:

```ts
const auth = useOidc({
  issuer: 'https://accounts.example.com',
  clientId: 'app',
  redirectUri: 'https://app.example.com/callback',
  postLogoutRedirectUri: 'https://app.example.com/goodbye', // register it with the provider
})
```

## Protecting routes

`createGuard` is a framework-neutral guard: it returns `true`, or a redirect to your login page carrying a **safe** `returnTo`. With `@pyreon/router`:

```ts
// @check
import { createGuard, safeReturnTo, useOidc } from '@pyreon/auth'
import { createRouter } from '@pyreon/router'

const auth = useOidc({
  issuer: 'https://accounts.example.com',
  clientId: 'app',
  redirectUri: 'https://app.example.com/callback',
})

const requireUser = createGuard({
  session: () => (auth.isAuthenticated() ? { sub: auth.subject() } : null),
  loginPath: '/login',
})

const requireAdmin = createGuard({
  session: () => (auth.isAuthenticated() ? { role: auth.claim('role') } : null),
  loginPath: '/login',
  allow: (s) => s.role === 'admin',
})

const Page = () => null

export const router = createRouter({
  routes: [
    { path: '/login', component: Page },
    { path: '/settings', component: Page, beforeEnter: (to) => {
      const r = requireUser(to.path)
      return r === true ? true : r.redirect
    } },
    { path: '/admin', component: Page, beforeEnter: (to) => {
      const r = requireAdmin(to.path)
      return r === true ? true : r.redirect
    } },
  ],
})

// On /login, after sign-in, go back where the user was heading — safely.
export const afterLogin = () => router.push(safeReturnTo(new URLSearchParams(location.search).get('returnTo')))
```

**`session` is synchronous.** It returns the session or `null`, never a Promise. When finding the session takes an `await` (`verifySession` does), await it first and give the guard the result:

```ts
// @check
import { createGuard } from '@pyreon/auth'

// Reads and verifies the session cookie: see "Sessions" below.
declare function currentUser(request: Request): Promise<string | null>

/** The answer for a visitor who is not signed in, or null to continue. */
export async function requireSignIn(request: Request): Promise<Response | null> {
  const { pathname, search } = new URL(request.url)
  // The sign-in itself: add the routes of your passkey sign-in to these.
  if (pathname === '/login' || pathname === '/auth/callback') return null
  const user = await currentUser(request)
  const r = createGuard({ session: () => user, loginPath: '/login' })(pathname + search)
  if (r === true) return null
  // Only a page load can come back after the sign-in.
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Sign in first', { status: 401 })
  return new Response(null, { status: 302, headers: { location: r.redirect, 'cache-control': 'private, no-store' } })
}
```

`returnTo` is attacker-controlled: anyone can send a victim a link to `/login?returnTo=//evil.example`. `safeReturnTo` accepts only a path that stays on your origin under the WHATWG URL parser — the parser browsers use — so it rejects every trick a hand-written prefix check misses (protocol-relative `//`, backslashes, a tab or newline the parser silently removes):

<Example file="./examples/auth/return-to-guard" title="createGuard and safeReturnTo" />

:::note[Guards are UX, the API is the gate]
A client-side guard decides what the user sees. It is not access control — your API must check the access token on every request, because the client is the user's to change.
:::

## Providers

Any OpenID Connect provider works with just its issuer. A few presets save looking up URLs:

```ts
// @check
import { createAuth, github, google, keycloak, sessionStorageFlowStore, withPreset } from '@pyreon/auth'

// One flow store for the tab; EACH provider has its own redirect URI.
const flows = sessionStorageFlowStore()

// OIDC providers: the preset supplies the issuer and the default scope.
const kc = keycloak('https://sso.example.com', 'acme')
createAuth({
  issuer: kc.issuer,
  client: withPreset(kc, { clientId: 'web', redirectUri: 'https://app.example.com/auth/callback/keycloak' }),
  flows,
  redirect: (url) => location.assign(url),
})

createAuth({
  issuer: google.issuer,
  client: withPreset(google, {
    clientId: 'app.apps.googleusercontent.com',
    redirectUri: 'https://app.example.com/auth/callback/google',
    authorizationParams: { access_type: 'offline', prompt: 'consent' },
  }),
  flows,
  redirect: (url) => location.assign(url),
})

// OAuth2-only providers have no discovery and no ID token: pass the endpoints.
createAuth({
  metadata: github,
  client: { clientId: 'Iv1.abc', redirectUri: 'https://app.example.com/auth/callback/github', scope: 'read:user' },
  flows,
  redirect: (url) => location.assign(url),
})
```

| Export | Kind | Notes |
| --- | --- | --- |
| `google` | OIDC preset | `https://accounts.google.com`. |
| `keycloak(base, realm)` | OIDC preset | `https://<base>/realms/<realm>`. |
| `github` | OAuth2 metadata | No ID token: `claims()` stays `null`; fetch the user from GitHub's API with the access token. |
| `facebook(version?)` | OAuth2 metadata | Same as GitHub. |
| `oauth2(issuer, authorize, token)` | Build your own | For any other OAuth2-only provider. |

:::warning[One redirect URI per provider]
Give every provider its own redirect URI (register `/auth/callback/github` at GitHub, `/auth/callback/google` at Google). Most providers do not send `iss` on the redirect, so the redirect URI is the only thing that says which provider answered: with a shared one, a malicious or compromised provider you also offer can bounce the user to an honest one and receive the honest provider's code and your PKCE verifier (the OAuth mix-up attack, [RFC 9700 §4.4](https://www.rfc-editor.org/rfc/rfc9700#section-4.4)). Instances are registered process-wide by redirect URI: two providers may share one only if both send RFC 9207 `iss` (a multi-tenant Keycloak, say); a provider known not to is refused when it is constructed (explicit metadata) or when it signs in (`redirect_shared`, after discovery), and every callback on a shared URI must then carry `iss`. `auth.dispose()` releases an instance's claim (`useOidc` does it when its component unmounts, the iOS container on deinit, `rememberPyreonOidcAuth` when it leaves the composition); a disposed instance that signs in again registers again. The registry only sees providers that exist in the same process at the same time — not a page that builds only the provider the user picked — so separate redirect URIs remain the complete defence. It lives as long as the page or process: a module-level `createAuth` whose issuer you edit during hot reload keeps its old claim until a full reload, and in your own tests call `dispose()` on every instance a test creates. Native apps follow the same rule — see "Redirect URIs for native apps".
:::

GitHub and Facebook are OAuth2, not OpenID Connect, so there is no verified identity to read — `useOidc` (which is OIDC) does not apply to them; use `createAuth` with `metadata`. Explicit metadata without a `jwks_uri` is treated as plain OAuth 2.0, so these sign in without an ID token (configured by `issuer` instead, discovery would refuse the provider with `no_jwks`); still set `scope` to the scopes the provider knows (`read:user user:email` for GitHub).

## Errors

`error()` is a short code, identical on web, iOS and Android, so one `switch` handles every platform. `status()` is `'error'` while a code is set; after `cancelled` it is `'signedOut'`.

| Code | When | What to do |
| --- | --- | --- |
| `cancelled` | Native: the user closed the browser before finishing. Web: `resetScope('user')` ran while the sign-in was on its way. | Nothing — show the sign-in button again. |
| `provider_error` | The provider redirected back with `error=` (the user clicked Deny, consent was required, …). | Offer to try again. |
| `network_error` | A request to the provider could not be made (offline, DNS, TLS). | Retry when online. |
| `timeout` | The provider did not answer a request within `timeoutMs` (default 30 s; on iOS and Android, 30 s without data). | Retry; a refresh keeps the session. Raise `timeoutMs` only for a provider that is slow by design — and for one that rotates refresh tokens, since a refresh it processed after the client gave up spends the held token (see "When a refresh fails"). |
| `invalid_timeout` | `timeoutMs` is negative, `NaN` or not a number (web). | Pass milliseconds ≥ 0; `0` or `Infinity` for no deadline. |
| `invalid_option` | Another numeric option (`skew`, `maxAge`, `max`, `window`, `lastUsedStep`, …) is `NaN`, not a number or out of range. `skew` goes up to 600 seconds, the TOTP `window` up to 10 steps. Or `session` or `allow` of a `createGuard` returned a function. | The message names the option. Common causes are `Number(process.env.X)` with `X` unset, and a signal that was not read: `session: () => user()`, not `() => user`. |
| `async_guard` | `session` or `allow` of a `createGuard` returned a Promise. | Await it first and return the result. |
| `discovery_failed` | The discovery document was missing, not JSON, or lacked endpoints. | Check the `issuer` value. |
| `issuer_mismatch` | Discovery or the redirect's `iss` named a different issuer — the IdP mix-up attack. | Check the `issuer`; if it is right, the redirect was not from your provider. |
| `issuer_missing` | The provider advertises RFC 9207 but the redirect had no `iss`. | A proxy stripped the parameter, or the redirect was forged. |
| `state_mismatch` / `unknown_flow` | The redirect's `state` matched no pending sign-in that this client started in this browser. | Usually a stale or replayed redirect (back button), a callback link opened in another browser, or a sign-in that `signOut()` ended while it was on its way. Start again. |
| `unbound_flow` | Server: the callback request carried no flow-binding cookie (`createFlowBinding`), or a different one. | The sign-in was started in another browser, or more than ten minutes ago. Start again. |
| `redirect_mismatch` | The redirect arrived somewhere other than the sign-in's own redirect URI. | Another provider answered (mix-up), or the redirect URI registered with the provider differs from the one configured. |
| `flow_expired` | More than ten minutes passed between `signIn()` and the redirect. | Start again. |
| `missing_code` | The redirect carried neither a code nor an error. | Check the provider's client configuration (response type `code`). |
| `token_exchange_failed` | The token endpoint refused the code (expired, reused, wrong redirect URI, PKCE mismatch). | Check the redirect URI is registered exactly; start again. |
| `bad_token_response` | The token response was not JSON or had no bearer access token. | A provider or proxy fault. |
| `missing_id_token` | An `openid` sign-in got a token response without an ID token. | The client is registered for plain OAuth at the provider: register it for OpenID Connect, or drop `openid` from `scope`. |
| `no_jwks` / `jwks_failed` | The provider published no signing keys (a discovery document without `jwks_uri`, or an ID token from explicit metadata without one), or they could not be fetched. | A provider fault — an ID token that cannot be verified is refused, not trusted. For a plain OAuth 2.0 provider, use `createAuth({ metadata: oauth2(…) })` instead of `issuer`; `useOidc` and the iOS / Android containers support OpenID Connect providers only. |
| `bad_signature` / `no_key` | The ID token was not signed by a key the provider publishes. | A forged token, or a key rotation the provider has not published yet. |
| `bad_nonce` | The ID token belongs to a different sign-in. | A replayed or injected token. Start again. |
| `bad_iss` / `bad_aud` / `bad_azp` | The token was issued by someone else or for another client. | Check `issuer` and `clientId`. |
| `expired` / `not_yet_valid` | The token's time window (`exp`, `nbf`, or an `iat` in the future) does not include now (±60 s). | Check the device clock. |
| `too_old` | `verifyIdToken` with `maxAge`: the token was issued longer ago than allowed. | Sign in again. |
| `bad_alg` / `bad_token` | An unsupported algorithm (only RS256 and ES256 are accepted) or a malformed token. | — |
| `no_refresh_token` | `refresh()` without a refresh token. | Request `offline_access` (or Google's `access_type: 'offline'`). |
| `subject_changed` | A refreshed ID token named a different user, or arrived for a session that signed in without one. | The session is cleared; sign in again. |
| `insecure_url` / `invalid_url` | An issuer or endpoint was not https (loopback http is allowed for local development). | Fix the configuration. |
| `reserved_param` | `authorizationParams` tried to set a parameter the flow owns (`state`, `nonce`, PKCE, `redirect_uri`, …). | Remove it — those cannot be overridden. |
| `browser_failed` / `no_browser` | Native: the system browser could not be opened. | Rare; the device has no browser. |

## Server-side flows

`useOidc` is for the app the user holds. On a server — a backend-for-frontend, an SSR app that keeps tokens out of the browser — use the layer underneath.

**`createAuth`** is the same reactive state machine with every dependency explicit. On a server two things are yours to supply:

- **A flow store all your instances share.** `FlowStore` maps opaque keys to pending flows; `take` must read **and** delete in one atomic step. The key is computed by `@pyreon/auth` from the `state`, the provider, the client, the redirect URI and the browser binding, so a store cannot hand a flow to anyone else.
- **A browser binding.** The `state` travels in the callback URL, so it cannot say which browser started the sign-in. Without a binding, an attacker starts a sign-in on your server, completes it at the provider as **themselves**, and sends the callback URL to a victim: the victim's browser finishes it and is now signed in to the attacker's account (login CSRF — PKCE does not help, the verifier is on your server). `createFlowBinding` puts a random value in a `__Host-` cookie when the sign-in starts; `readFlowBinding` reads it on the callback. A callback from any other browser finds no flow. `createAuth` refuses to start without a binding.

```ts
// @check
import { createAuth, createFlowBinding, readFlowBinding, safeReturnTo } from '@pyreon/auth'
import type { FlowStore, PendingFlow } from '@pyreon/auth'

// e.g. Redis: SET with EX on save, GETDEL on take.
declare const kv: {
  set(key: string, value: string, ttlSeconds: number): Promise<void>
  getdel(key: string): Promise<string | null>
}
// Sets the session cookie and redirects: see "Sessions" below.
declare function startSession(sub: string, location: string): Promise<Response>

/** One per request: `page.returnTo` is stored with the pending sign-in and comes back with it. */
const flowStore = (page: { returnTo: string | null }): FlowStore => ({
  save: (key, flow) => kv.set(`oidc:${key}`, JSON.stringify({ flow, returnTo: page.returnTo }), 600),
  take: async (key) => {
    const raw = await kv.getdel(`oidc:${key}`)
    if (!raw) return null
    const saved = JSON.parse(raw) as { flow: PendingFlow; returnTo: string | null }
    page.returnTo = saved.returnTo
    return saved.flow
  },
})

const config = {
  issuer: 'https://accounts.example.com',
  client: { clientId: 'bff', redirectUri: 'https://app.example.com/auth/callback' },
}

// GET /login?returnTo=/settings
export async function login(req: Request): Promise<Response> {
  const binding = createFlowBinding(req.headers.get('cookie'))
  const flows = flowStore({ returnTo: new URL(req.url).searchParams.get('returnTo') })
  let location = ''
  await createAuth({ ...config, flows, binding: binding.value, redirect: (url) => (location = url) }).signIn()
  if (!location) return new Response('Sign-in is not available right now', { status: 503 }) // the provider did not answer
  return new Response(null, { status: 302, headers: { location, 'set-cookie': binding.setCookie } })
}

// GET /auth/callback
export async function callback(req: Request): Promise<Response> {
  const page: { returnTo: string | null } = { returnTo: null }
  const auth = createAuth({ ...config, flows: flowStore(page), binding: readFlowBinding(req.headers.get('cookie')), redirect: () => {} })
  const { pathname, search } = new URL(req.url)
  await auth.handleCallback(pathname + search) // the path: see "Behind a proxy" below
  const claims = auth.claims()
  if (auth.status() !== 'signedIn' || !claims) return new Response('Sign-in failed', { status: 400 })
  return startSession(claims.sub, safeReturnTo(page.returnTo))
}
```

**Rate limits.** `/login` and `/auth/callback` answer visitors who are not signed in, and each request can store a pending sign-in or call the provider. Limit both per client address, at your proxy or with a [`createAttemptLimiter`](#limiting-attempts). Its default of 5 attempts in 15 minutes is meant for one account; a whole office can share one address, so give these routes a higher `max`, such as `createAttemptLimiter({ max: 100 })`. Take the address from the connection, or from a header that only your proxy can set: a header the client can send is a new address on every request.

**One process or many.** `memoryFlowStore()` keeps at most 1000 pending sign-ins, in the memory of one process, and drops the oldest first. When more than that start while a visitor is still at the provider, that visitor's callback fails with `unknown_flow` and the sign-in has to be started again. Use it in tests, in development, or for a single small instance. With several instances, or behind a serverless platform, use a shared store with an expiry, as above.

**Behind a proxy.** A server behind a TLS-terminating proxy sees its internal URL (`http://127.0.0.1:3000/auth/callback?…`), not the public one the provider redirected to, and the callback check refuses it (`redirect_mismatch`). Pass `handleCallback` the request's **path and query** (Node's `req.url` is exactly that): it is resolved against the origin of your configured `redirectUri`. `X-Forwarded-*` headers are never read. The low-level `parseCallback` takes only an absolute URL (`invalid_callback` otherwise): build it from your configured public origin.

**HTTPS in development.** The binding cookie is `__Host-`, which requires `Secure`. Safari does not set a Secure cookie on `http://localhost`, so a local server sign-in there fails with `unbound_flow`. Run the dev server over HTTPS — `https()` from `@pyreon/zero/server`. `response_mode=form_post` is not supported: the cross-site POST would not carry the `SameSite=Lax` binding cookie, so it is a reserved parameter.

The individual steps are exported too, for flows that do not fit a state machine: `discover`, `beginAuthorization`, `parseCallback`, `exchangeCode`, `refreshTokens`, `endSessionUrl`, plus `verifyIdToken` with a rotating key cache:

```ts
// @check
import { createJwksCache, discover, verifyIdToken } from '@pyreon/auth'

const meta = await discover('https://accounts.example.com')
const jwks = createJwksCache(meta) // refetches (throttled) when a token's key is not in the cached set

export async function identify(idToken: string, expectedNonce: string) {
  const claims = await verifyIdToken(idToken, jwks, meta, { clientId: 'bff', nonce: expectedNonce })
  return claims.sub
}
```

## Sessions

After a server-side sign-in, give the browser a **signed session cookie** instead of the tokens. `signSession` produces an HMAC-SHA-256 signed value with an expiry and a unique `jti`; `verifySession` returns the payload or `null`; `sessionCookie` builds a `Set-Cookie` header with the safest attributes (`__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`):

```ts
// @check
import { sessionCookie, signSession, verifySession } from '@pyreon/auth'

const maxAge = 8 * 60 * 60
const revoked = new Set<string>() // logout everywhere, a stolen device

/** Read on first use, not on import: a build or prerender that imports this module needs no secret. */
function secrets(): string[] {
  const current = process.env.SESSION_SECRET
  if (!current) throw new Error('SESSION_SECRET is not set') // never run on the previous one alone
  const previous = process.env.SESSION_SECRET_PREVIOUS
  return previous ? [current, previous] : [current] // the first signs, all of them verify
}

/** `location`: a path of your own, such as the result of `safeReturnTo`. */
export async function startSession(sub: string, location = '/'): Promise<Response> {
  const value = await signSession({ sub }, { secrets: secrets(), maxAge })
  return new Response(null, { status: 303, headers: { location, 'set-cookie': sessionCookie('session', value, { maxAge }) } })
}

/** The first cookie with exactly this name; only spaces and tabs around it are ignored. */
function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const cookie = /^[ \t]*([^ \t=]+)[ \t]*=[ \t]*(.*)/.exec(part)
    if (cookie?.[1] === name) return cookie[2] ?? null
  }
  return null
}

export async function currentUser(request: Request): Promise<string | null> {
  const value = readCookie(request, '__Host-session')
  if (!value) return null
  const session = await verifySession(value, { secrets: secrets(), isRevoked: (jti) => revoked.has(jti) })
  return session?.sub ?? null
}
```

Secrets must be at least 32 characters — shorter ones throw at the first call, not at the first breach. Edit a character of a signed value, rotate the secret, or revoke the session:

<Example file="./examples/auth/signed-session" title="Signed sessions — tamper, rotate, revoke" />

## Two-factor codes (TOTP)

`generateTotpSecret`, `totp` and `verifyTotp` implement RFC 6238 — the six-digit codes of Google Authenticator, 1Password, Authy and every other authenticator app.

Enrolment: generate a secret, show it as an `otpauth://` QR code, and ask for one code to confirm the user scanned it. Verification: check the code within ±1 time step (to tolerate clock drift), and **claim the matched step** so the same code cannot be used twice. Claiming is one conditional write, not a read followed by a save: when two requests bring the same code at the same moment, only one of them changes the row.

```ts
// @check
import { createAttemptLimiter, verifyTotp } from '@pyreon/auth'

const limiter = createAttemptLimiter({ max: 5, windowMs: 15 * 60_000 })

interface User { id: string; totpSecret: string; lastTotpStep?: number }

// One atomic statement; true when it changed a row:
//   UPDATE users SET last_totp_step = :step
//   WHERE id = :id AND (last_totp_step IS NULL OR last_totp_step < :step)
declare function claimTotpStep(userId: string, step: number): Promise<boolean>

export async function checkSecondFactor(user: User, code: string): Promise<'ok' | 'wrong' | 'locked'> {
  const gate = limiter.attempt(user.id)
  if (!gate.allowed) return 'locked'
  const r = await verifyTotp(user.totpSecret, code, { lastUsedStep: user.lastTotpStep })
  if (!r.ok || !(await claimTotpStep(user.id, r.step))) return 'wrong' // a code is single-use
  limiter.reset(user.id)
  return 'ok'
}
```

<Example file="./examples/auth/totp-live" title="TOTP — live codes and single-use verification" />

A secret must be at least 128 bits. Enrolments from before that rule (80-bit secrets) verify with `verifyTotpWithMigration`, which also hands back `reEnrol` — a fresh 160-bit secret — for them. Show it as a new setup key, and replace the stored secret only once a code from it verifies; until then the old one keeps working:

```ts
// In checkSecondFactor, in place of the verifyTotp line and the line below it.
// The limiter before them, and limiter.reset and return 'ok' after them, stay.
const r = await verifyTotpWithMigration(user.totpSecret, code, { lastUsedStep: user.lastTotpStep })
if (!r.ok || !(await claimTotpStep(user.id, r.step))) return 'wrong'
if (r.reEnrol) await offerReEnrolment(user, r.reEnrol) // swap after verifyTotp(r.reEnrol, newCode) succeeds
```

## Limiting attempts

A six-digit code has a million values; without a limit, an attacker tries them all. `createAttemptLimiter` counts attempts per key (an account id, and an IP for unauthenticated endpoints) inside a window, and is bounded so a flood of keys cannot exhaust memory. Call `reset` after a **successful** check:

<Example file="./examples/auth/attempt-limiter" title="createAttemptLimiter" />

It is per process. With several server instances, keep the same counters in a shared store.

## Passkeys

`verifyRegistration` and `verifyAssertion` are the server half of WebAuthn passkeys, for ES256 (P-256) and RS256 (RSA ≥ 2048 bits — Windows Hello) with `none` attestation. The stored key's type decides the algorithm, never the incoming assertion.

The browser half is the standard WebAuthn API:

```ts
// Registration (browser)
const credential = (await navigator.credentials.create({
  publicKey: {
    challenge, // from passkeyChallenge() on the server, base64url-decoded
    rp: { id: 'example.com', name: 'Example' },
    user: { id: userIdBytes, name: 'ada@example.com', displayName: 'Ada' },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 }, // ES256
      { type: 'public-key', alg: -257 }, // RS256
    ],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  },
})) as PublicKeyCredential
// POST credential.rawId, response.clientDataJSON and response.attestationObject (base64url) to the server.
```

On the server, both ceremonies start with a fresh challenge from `passkeyChallenge()`, stored with a short expiry together with the user it is for. A signed-out visitor has no session to store it under, so `createFlowBinding` gives the browser a cookie of its own. When the response arrives, **take** the challenge — read and delete in one step — so each one is used once:

```ts
// @check
import { createAttemptLimiter, createFlowBinding, passkeyChallenge, readFlowBinding } from '@pyreon/auth'

// e.g. Redis: SET with EX on save, GETDEL on take.
declare const kv: {
  set(key: string, value: string, ttlSeconds: number): Promise<void>
  getdel(key: string): Promise<string | null>
}
// From the connection, or from a header only your proxy can set.
declare function clientAddress(request: Request): string

export const site = { origin: 'https://example.com', rpId: 'example.com' }
const cookie = { name: 'passkey' }
// Every attempt needs a new challenge, so this limit covers both ceremonies.
const limiter = createAttemptLimiter({ max: 100 })

/** POST. `userId`: the signed-in user who adds a passkey, or null for a sign-in. */
export async function startCeremony(request: Request, userId: string | null): Promise<Response> {
  if (!limiter.attempt(clientAddress(request)).allowed) return new Response('Try again later', { status: 429 })
  const browser = createFlowBinding(request.headers.get('cookie'), cookie)
  const challenge = passkeyChallenge()
  await kv.set(`passkey:${browser.value}`, JSON.stringify({ challenge, userId }), 300)
  return Response.json({ challenge }, { headers: { 'set-cookie': browser.setCookie, 'cache-control': 'no-store' } })
}

/** The challenge this browser started for this user (null: for a sign-in), once. */
export async function takeChallenge(request: Request, userId: string | null): Promise<string | null> {
  const browser = readFlowBinding(request.headers.get('cookie'), cookie)
  const raw = browser ? await kv.getdel(`passkey:${browser}`) : null
  if (!raw) return null
  const started = JSON.parse(raw) as { challenge: string; userId: string | null }
  return started.userId === userId ? started.challenge : null
}

/** The reason goes to the log; the browser gets the same answer every time. */
export function refused(reason: string): Response {
  console.warn(`passkey refused: ${reason}`)
  return new Response('That did not work. Please try again.', { status: 400 })
}
```

Registration, for a signed-in user, stores the credential:

```ts
// @check
import { verifyRegistration } from '@pyreon/auth'
import type { Jwk, RegistrationInput } from '@pyreon/auth'

// From the block above.
declare const site: { origin: string; rpId: string }
declare function takeChallenge(request: Request, userId: string | null): Promise<string | null>
declare function refused(reason: string): Response

interface Passkey { userId: string; credentialId: string; publicKey: Jwk; signCount: number }
/** INSERT with a unique index on the credential id; false when the id exists already. */
declare function insertPasskey(passkey: Passkey): Promise<boolean>

/** `userId` comes from the session, never from the request body. */
export async function register(request: Request, userId: string, input: RegistrationInput): Promise<Response> {
  const challenge = await takeChallenge(request, userId)
  if (!challenge) return refused('no challenge')
  const reg = await verifyRegistration(input, { ...site, challenge })
  if (reg.ok === false) return refused(reg.reason)
  const { credentialId, publicKey, signCount } = reg
  // A credential id belongs to one account: refuse a known one, never overwrite it.
  if (!(await insertPasskey({ userId, credentialId, publicKey, signCount }))) return refused('known credential id')
  return new Response(null, { status: 204 })
}
```

Sign-in passes back the stored key and count, then raises the count with one conditional write. Two sign-ins that arrive at the same moment with the same count cannot both change the row, and a slower write cannot lower it:

```ts
// @check
import { verifyAssertion } from '@pyreon/auth'
import type { AssertionInput, Jwk } from '@pyreon/auth'

// From the blocks above.
declare const site: { origin: string; rpId: string }
declare function takeChallenge(request: Request, userId: string | null): Promise<string | null>
declare function refused(reason: string): Response
declare function startSession(userId: string): Promise<Response>

declare const passkeys: {
  find(credentialId: string): Promise<{ userId: string; publicKey: Jwk; signCount: number } | null>
  /**
   * UPDATE passkeys SET sign_count = :next WHERE credential_id = :id
   *   AND (sign_count IS NULL OR sign_count < :next);
   * true when it changed a row.
   */
  raiseSignCount(credentialId: string, next: number): Promise<boolean>
}

export async function signIn(request: Request, credentialId: string, input: AssertionInput): Promise<Response> {
  const challenge = await takeChallenge(request, null)
  if (!challenge) return refused('no challenge')
  const passkey = await passkeys.find(credentialId)
  if (!passkey) return refused('unknown passkey')
  const { userId, publicKey, signCount } = passkey
  const result = await verifyAssertion(input, { ...site, challenge, publicKey, signCount })
  if (result.ok === false) return refused(result.reason)
  // Synced passkeys always send 0, which verifyAssertion accepts only while the stored count is 0 too.
  const counted = result.signCount === 0 || (await passkeys.raiseSignCount(credentialId, result.signCount))
  return counted ? startSession(userId) : refused('sign count did not go up')
}
```

`origin` must match exactly: scheme, host and port. Keep `origin` and `rpId` fixed in your configuration, and never take them from the `Host` header. A later change of `rpId` makes every stored passkey unusable. A browser has one pending challenge at a time; starting again replaces it.

User verification (biometric or PIN) is required by default (`requireUserVerification: true`). A `signCount` that fails to increase is rejected, because it signals a cloned authenticator. Ceremonies from a cross-origin iframe are refused unless you opt in with `allowCrossOrigin`.

## Native (iOS and Android)

`useOidc` is the shared-source entry point. In a [multiplatform](/docs/multiplatform) app the same call compiles to the native session container `PyreonOidcAuth` — SwiftUI on iOS, Compose on Android — which runs the whole flow natively:

- discovery, S256 PKCE, `state` and `nonce`;
- the system browser — `ASWebAuthenticationSession` on iOS, a Custom Tab on Android;
- the code exchange and ID-token verification against the provider's keys (RS256 / ES256), with the same checks in the same order as the web;
- refresh and provider sign-out;
- the session kept in the **Keychain / Keystore** (through `@pyreon/storage`), so the app is still signed in after a relaunch — and an expired session that has a refresh token refreshes itself on launch. A stored session with no verified subject under an `openid` scope (one an earlier version accepted from a token response without an ID token) is not restored: it is removed and the user signs in again.

The shared component is exactly what you write for the web:

```tsx
import { useOidc } from '@pyreon/auth'
import { Show } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'

export function Account() {
  const auth = useOidc({
    issuer: 'https://accounts.example.com',
    clientId: 'app',
    redirectUri: 'https://app.example.com/callback', // web
    nativeRedirectUri: 'com.example.app:/oauth', // iOS + Android
    scope: 'openid profile email offline_access',
  })
  return (
    <Stack>
      <Show when={auth.isAuthenticated()}>
        <Text>{auth.claim('email') ?? ''}</Text>
        <Button onPress={() => auth.signOut({ endProviderSession: true })}>Sign out</Button>
      </Show>
      <Show when={auth.status() !== 'signedIn'}>
        <Button onPress={() => auth.signIn()}>Sign in</Button>
      </Show>
      <Show when={auth.error() !== undefined}>
        <Text>{auth.error() ?? ''}</Text>
      </Show>
    </Stack>
  )
}
```

`status()` returns the same strings and `error()` the same codes on all three targets, so comparisons like `auth.status() !== 'signedIn'` and a `switch` over `auth.error()` are portable.

### Redirect URIs for native apps

A native app cannot receive a redirect at your website's `/callback`. Register a second redirect with the provider and pass it as `nativeRedirectUri`:

- a **custom scheme** of your app — `com.example.app:/oauth` (use a reverse-DNS name you own; many providers require it); or
- a **claimed https link** — an Android App Link / iOS universal link. On iOS 17.4+ `ASWebAuthenticationSession` matches an https callback directly.

**One `nativeRedirectUri` per provider.** A native app has one scheme, so it is tempting to give every provider `com.example.app:/oauth`. Do not: the system browser hands the callback to the session that opened it, so a malicious or compromised provider could bounce the user to an honest one that sends no `iss` and receive the honest code and your verifier (the mix-up attack above). Use one path per provider — `com.example.app:/oauth/google`, `com.example.app:/oauth/github` — and register each with its provider. The compiler warns about two issuers on one `nativeRedirectUri` in a file, and at run time `PyreonOidcAuth` refuses to sign in on a shared redirect URI unless the provider sends `iss` (`redirect_shared`), and then requires `iss` on the callback.

Without `nativeRedirectUri`, native apps reuse `redirectUri` and the compiler warns, because an https page of your website is rarely what a native app should receive.

### Per-platform setup

**iOS** — nothing to configure. `ASWebAuthenticationSession` hands the redirect straight back to the app; no URL-type registration is needed for the sign-in itself.

**Android** — declare two activities in `AndroidManifest.xml` (the runtime ships as sources, not an AAR, so there is no library manifest to merge), with the scheme of your `nativeRedirectUri`:

```xml
<activity
    android:name="com.pyreon.runtime.PyreonAuthActivity"
    android:exported="false"
    android:launchMode="singleTask"
    android:theme="@android:style/Theme.Translucent.NoTitleBar" />
<activity
    android:name="com.pyreon.runtime.PyreonAuthRedirectActivity"
    android:exported="true">
  <intent-filter>
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="com.example.app" />
  </intent-filter>
</activity>
```

`PyreonAuthActivity` opens the browser and waits; `PyreonAuthRedirectActivity` receives the provider's redirect and hands it back. If the user returns to the app without finishing (back button, closed tab), sign-in ends promptly with `cancelled` instead of hanging. A Custom Tab is used when the browser supports it, with no `androidx.browser` dependency.

`PyreonAuthRedirectActivity` has to be exported, so any installed app can start it. It forwards only the answer to the sign-in in flight — the same redirect target and that request's `state` — and drops anything else, so another app can neither cancel nor feed a sign-in. (A provider error sent without the `state` is dropped too; the user's return then reports `cancelled`.) It cannot stop another app that registers the same custom scheme from receiving the real redirect instead — PKCE keeps the code useless to it, but the sign-in fails. **Prefer an App Link:** an `https` `nativeRedirectUri` on a domain you control, verified by `/.well-known/assetlinks.json` (package name and signing-certificate SHA-256) and an intent filter with `android:autoVerify="true"` and `android:scheme="https"`, `android:host`, `android:path`. Check it with `adb shell pm get-app-links <your.package>`: an unverified App Link falls back to a chooser, no better than a custom scheme.

### What compiles to native, and what does not

Native code bakes the configuration in at compile time, so `useOidc`'s options must be **static** — string literals or module-level `const`s:

| You write | Native result |
| --- | --- |
| `issuer`, `clientId`, `nativeRedirectUri`, `scope`, `postLogoutRedirectUri`, `authorizationParams` as literals | Baked into `PyreonOidcAuth(…)` |
| `flows`, `redirect`, `fetch`, `timeoutMs` | Web-only — ignored on native, silently (native transports time out after 30 s without data) |
| An option read from props or computed at runtime | Warning naming the option; nothing is emitted |
| An `http://` issuer that is not loopback | Warning — native refuses it exactly as the web does |
| A reserved `authorizationParams` key (`state`, `nonce`, …) | Warning |
| `signOut({ postLogoutRedirectUri })` per call | Warning — pass it once, in the `useOidc` options |
| `signOut({ revokeTokens })` | Warning — native always revokes when the provider advertises it |
| `` authorization: `Bearer ${auth.accessToken() ?? ''}` `` in a `useQuery` `queryFn` | Sent, built on the device for every request — see [Calling your API](#calling-your-api) |
| `bearer(() => auth.accessToken())` on an `@pyreon/http` client | Web and server only — no native lowering |

The lower-level API — `createAuth`, `discover`, `exchangeCode`, sessions, TOTP, passkeys and `createGuard` — is web and server code. A native app holds one session per `useOidc` call: create it once at the root and pass it down.

### Parity is tested, not assumed

The web, Swift and Kotlin verifiers share one answer sheet: `native/tests/vectors.json`, a set of signed ID tokens — valid ones and every rejection the verifier makes — that all three must judge identically, down to the error code. The native containers also run end to end against an in-process provider that enforces PKCE and the nonce.

:::warning[Native sign-in is not verified on a device against a real provider]
The native sources are built in CI against the iOS and Android SDKs (the `native-tasks` app, which uses `useOidc`), and on a real iOS simulator and Android emulator its sign-in panel has been driven only to the `network_error` path (an unreachable issuer). A complete sign-in — system browser, a real provider's login page, the redirect back into the app, the code exchange — has not been run on a device. Test your own provider on your own devices before you depend on it.
:::

## Testing

Everything that touches the network is injectable, so a sign-in can be tested without a browser trip or a live provider. Pass your own `fetch` (a fake provider), a `memoryFlowStore()`, and a `redirect` that plays the provider's login page:

```ts
import { memoryFlowStore, useOidc } from '@pyreon/auth'

const auth = useOidc({
  issuer: 'https://idp.test',
  clientId: 'app',
  redirectUri: 'https://app.test/callback',
  fetch: fakeProvider.fetch, // serves discovery, JWKS and the token endpoint
  flows: memoryFlowStore(),
  redirect: (url) => {
    // "Log in" at the fake provider and come back with a code.
    void fakeProvider.authorize(url).then((back) => auth.handleCallback(back))
  },
})

await auth.signIn()
// …await until auth.status() is no longer 'signingIn'
expect(auth.claim('email')).toBe('ada@example.dev')
```

The live demo at the top of this page is built exactly this way — its provider is [`docs/src/examples/auth/fake-provider.ts`](https://github.com/pyreon/pyreon/blob/main/docs/src/examples/auth/fake-provider.ts), about a hundred lines that sign real ES256 tokens with Web Crypto and enforce PKCE. Copy it into your test suite. For the most realistic test, run [`oidc-provider`](https://github.com/panva/node-oidc-provider) in-process, as this package's own interop suite does.

## Security model

**On by default, and not configurable down:**

- Authorization code flow with **S256 PKCE**, `state` and `nonce`. The implicit flow, the password grant and PKCE `plain` are not offered.
- **Login-CSRF defence:** every pending flow is bound to the browser that started it (the tab's own storage in a browser; a `__Host-` binding cookie on a server), so an attacker's callback URL completes nothing in a victim's browser.
- **IdP mix-up defence** ([RFC 9700 §4.4](https://www.rfc-editor.org/rfc/rfc9700#section-4.4)), on web, iOS and Android: one redirect URI per provider, shared only between providers that send RFC 9207 `iss` (enforced process-wide; the compiler warns about a shared `nativeRedirectUri`); the callback must arrive at the flow's own redirect URI, `iss` is checked when present and required on a shared URI, and discovery must name the same issuer.
- **https only** for the issuer and every endpoint it advertises (loopback http allowed for local development), and no following of redirects on provider calls.
- **Single-use pending flows** that expire after ten minutes; the authorization code is scrubbed from the URL and history before anything awaits. When the browser refuses that write (Safari allows 100 history writes in 10 seconds), the sign-in goes on and the code is removed as soon as the browser allows it.
- ID tokens: **RS256 and ES256 only** (no `none`, no HMAC algorithm confusion), keys chosen by `kid`, `alg`, `use` and `key_ops`, RSA keys under 2048 bits ignored, `crit` headers refused, other token types of the same provider refused (`typ`, `events`), strict canonical base64url, `iss` / `aud` / `azp` / `exp` / `nbf` / `iat` / `sub` / `nonce` all checked.
- Refresh: one in flight per session, so a rotating refresh token is never presented twice.
- Sessions: HMAC-SHA-256 compared without an early exit (only the fixed signature length can leak), ≥ 32-character secrets, `__Host-` + `HttpOnly` + `Secure` + `SameSite=Lax` cookies.
- `returnTo` validated with the URL parser browsers use, after resolving dot segments and decoding (no `//host` in any spelling).

**Known limits: do these before you ship.**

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
- **Move TOTP secrets under 128 bits to new ones.** Secrets of 80 to 127 bits throw unless you pass `allowShortSecret: true`; shorter ones always throw. `verifyTotpWithMigration(secret, code, { lastUsedStep })` checks the old secret and returns a 160-bit `reEnrol`. Claim the matched step as in [Two-factor codes (TOTP)](#two-factor-codes-totp), and replace the stored secret only after `verifyTotp(reEnrol, code)` succeeds.
- **iOS: sign out on the first launch if a reinstall must start signed out.** Keychain items survive an uninstall and reinstall of the app.
- **Give a custom `PyreonAuthTransport` its own deadline.** `timeoutMs` is web-only, and a custom transport has only the deadline it sets itself.
- **Install 0.56.0 or later.** Up to 0.55, an encrypted backup could move the iOS session to another device; 0.56 re-protects a stored session the next time it is read. 0.54.0 also has no npm provenance.

**Known limits: good to know.**

- **iOS and Android request deadlines are per read, not total.** The default transports time out after 30 s without data, so a response that trickles in can take longer.
- **The iOS session stays on the device.** After a restore or transfer to a new device the user signs in again. It is stored with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`, so a background refresh works while the device is locked, after the first unlock. To let it move with an encrypted backup, pass `useOidc({ …, sessionAccessibility: 'afterFirstUnlock' })` (a string literal; any `useSecureStorage` class is accepted), or in Swift `store: KeychainSecureBackend(service: "com.pyreon.auth", accessibility: .afterFirstUnlock)`. Android always keeps the session on the device; the web ignores the option.
- **Native sign-out reaches one process.** It signs out every live container over the same stored session (same client, issuer and secure store; different stores are separate sessions). Another process, such as an app extension sharing the Keychain, keeps its in-memory session until it next reads the store.
- **Two plain OAuth 2.0 sessions in one app cannot be told apart**, so native instances never adopt each other's refresh of one.
- **Native: `handleCallback` refuses a callback for another provider's sign-in**, and that sign-in stays pending.
- **Android: the exported `PyreonAuthRedirectActivity` forwards only the answer to the sign-in in flight**, so other apps cannot cancel or feed one.
- **Callback parameters are read by one rule on every target**, that of `URLSearchParams`: a repeated parameter means its first value, a bad `%` escape stays literal, and bytes that are not UTF-8 become U+FFFD.

**Your production checklist** — these need storage or policy only your app has:

- [ ] Throttle every guessable check (TOTP, passkeys, passwords) with an attempt limiter keyed by account, and by IP for unauthenticated endpoints.
- [ ] Make sessions revocable: pass `isRevoked` to `verifySession` and keep revoked `jti`s until they expire.
- [ ] On a server, bind every sign-in to the browser: `createFlowBinding` at login, `readFlowBinding` on the callback.
- [ ] Give each provider its own redirect URI.
- [ ] With more than one server instance, implement `FlowStore` over a shared store whose `take` is atomic.
- [ ] Rate-limit the sign-in and callback routes per client address, from a source the client cannot set.
- [ ] Take each passkey challenge from your store in one step (read and delete), and refuse a credential id you already have.
- [ ] Raise the stored passkey `signCount` with one conditional write, and pass it back on the next assertion.
- [ ] Claim the TOTP step with one conditional write, and pass it back as `lastUsedStep`, so a code works once.
- [ ] Validate access tokens on your API on every request — client-side guards are UX, not security.

## API overview

| Area | Exports |
| --- | --- |
| Sign-in (web + native) | `useOidc`, `sessionStorageFlowStore` |
| State machine | `createAuth`, `memoryFlowStore`, `AuthError` |
| Server-side binding | `createFlowBinding`, `readFlowBinding` |
| OIDC steps | `discover`, `beginAuthorization`, `parseCallback`, `exchangeCode`, `refreshTokens`, `revokeToken`, `endSessionUrl` |
| ID tokens | `verifyIdToken`, `createJwksCache` |
| Providers | `google`, `keycloak`, `github`, `facebook`, `oauth2`, `withPreset` |
| Route guards | `createGuard`, `safeReturnTo` |
| Sessions | `signSession`, `verifySession`, `sessionCookie` |
| Two-factor | `generateTotpSecret`, `totp`, `verifyTotp`, `verifyTotpWithMigration` |
| Passkeys | `passkeyChallenge`, `verifyRegistration`, `verifyAssertion` |
| Hardening | `createAttemptLimiter` |
| PKCE | `generateCodeVerifier`, `codeChallengeS256` |
| Passport bridge (`@pyreon/auth/passport`, server only) | `runStrategy(strategy, input, options?)` — run any Passport strategy without Express or Passport itself; resolves with a `PassportOutcome` (`success` / `fail` / `redirect` / `pass`) and rejects only on a strategy `error()`. Types: `PassportStrategyLike`, `PassportRequest`, `PassportInput`, `PassportOutcome` |

Every signature, option, option / result type and common mistake is in the [API reference](/docs/reference/auth).

<BenchCallout id="auth" />

<ComingFrom id="auth" />

<InlineSell id="permissions" />

<CrossSell id="auth" />
