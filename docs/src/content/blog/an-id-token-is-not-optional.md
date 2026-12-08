---
title: "An ID token is not optional"
description: "An OpenID Connect client that verifies the ID token only when one arrives will, one day, sign a user in with no verified identity at all. What the spec requires, what a missing ID token lets through, why every request to an identity provider needs a deadline, and how Pyreon 0.56 enforces both rules on the web, iOS and Android."
date: 2027-01-06
slug: an-id-token-is-not-optional
tags: [security, oauth, javascript, webdev]
cover: /blog/covers/an-id-token-is-not-optional.png
---

Here is a line that looks careful, close to what our own client did in 0.55:

```ts
const verified = t.id_token ? await verify(m, t.id_token, flow.nonce) : null
```

It verifies the ID token, checks the nonce, and only then trusts it. The bug is the `? :`. When the token response has no `id_token`, nothing is verified, nothing fails, and the code carries on to "signed in".

Our own OpenID Connect client had that shape until Pyreon 0.56. We found it in review ([#4930](https://github.com/pyreon/pyreon/issues/4930)), fixed it together with a second gap, missing deadlines on requests to the identity provider ([#4931](https://github.com/pyreon/pyreon/issues/4931)), and shipped both in [#4941](https://github.com/pyreon/pyreon/pull/4941). This post is for anyone who maintains, or depends on, an OIDC client in any language.

## What the spec says

OAuth 2.0 gives you an access token: permission to call an API. It says nothing about who the user is. OpenID Connect adds that, and the ID token is how: a signed statement from the provider about who signed in, for which client, when, and in answer to which request.

[OpenID Connect Core, section 3.1.3.3](https://openid.net/specs/openid-connect-core-1_0.html#TokenResponse), is explicit about the code flow's token response: in addition to the OAuth 2.0 parameters, `id_token` **MUST** be included. [Section 3.1.3.7](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) then lists what the client must check: the signature against the provider's published keys, the issuer, the audience, the expiry, and the `nonce` your client generated for this sign-in.

So for a sign-in that asked for `openid`, a token response without an ID token is not a variant. It is a broken response, and the only safe reading is "this sign-in failed".

## What accepting it lets through

If the client treats the missing token as "nothing to verify", three things follow:

- **A session with no verified identity.** The app's status says "signed in", but there is no signed statement of who the user is. Code that keys data by the user's subject gets `null`, and code that falls back to some other source of identity trusts something the provider never signed.
- **The nonce is never checked.** The nonce binds a token response to the sign-in your client started. Skip the ID token and you skip the one check that says this response belongs to this flow.
- **Whoever shapes the response decides.** The token response comes over the network from the provider. A misconfigured provider, a proxy, or anyone able to answer for the provider can leave the token out, and a client with the line above accepts the result.

We found a second door to the same room. A client usually learns the provider's endpoints from its discovery document, and that document lists the key set URL, `jwks_uri`. If the client treats "no `jwks_uri`" as "this provider does not do ID tokens", then the discovery response, which is network input like any other, can switch the check off. [OpenID Connect Discovery, section 3](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderMetadata), makes `jwks_uri` required, so its absence is an error, not a mode.

## Check your own client

Whatever language your OIDC client is written in:

1. **Find where the token response is handled.** Is ID-token verification conditional on its presence? If the scope included `openid`, a missing token must fail the sign-in.
2. **Check that the nonce is compared on every sign-in.** Not only when a token happens to arrive.
3. **Look at how a provider without ID tokens is configured.** Plain OAuth 2.0 providers exist (GitHub is one). Choosing one should be your configuration, never something a provider's response can select.
4. **Treat discovery as input.** A discovery document without `jwks_uri` should stop the sign-in before any redirect.
5. **On refresh, do not let a session gain an identity it never had.** OIDC allows a refresh response to omit the ID token. It should not allow a refresh to attach a new identity to a session that signed in without one.

## Every request to the provider needs a deadline

The second gap was quieter. A sign-in makes several requests to the identity provider: discovery, the key set, the code exchange, and later every refresh and revocation. Without a deadline, a provider that accepts the connection and then stalls leaves your app waiting, and in our case it left a stalled refresh in place so that every later `refresh()` returned a promise that never settled.

The fix has two details worth copying:

- **The deadline covers the body.** A server can send headers promptly and then trickle the body forever. A timeout that stops at the headers does not help.
- **A timeout is its own outcome.** Report it as a timeout, keep the session in an error state, and let the next refresh send a new request. One caveat we document instead of hiding: a provider that rotates refresh tokens with reuse detection may have processed the refresh the client gave up on, so the retry presents a spent token and the provider ends the session. For a slow provider that rotates, raise the deadline.

## What Pyreon 0.56 does

In `@pyreon/auth`:

- **An `openid` sign-in requires an ID token.** When the scope includes `openid` (the default `openid profile email` and every preset) and the provider publishes `jwks_uri`, a token response without `id_token` fails with `AuthError` `missing_id_token`, and the issued tokens are revoked.
- **Discovery is always OpenID Connect.** `discover()`, `createAuth({ issuer })` and `useOidc` refuse a discovery document without `jwks_uri` with `no_jwks`, before any redirect.
- **Plain OAuth 2.0 is your choice, in code.** A scope without `openid`, or explicit metadata without `jwks_uri`:

```ts
import { createAuth, github } from '@pyreon/auth'

createAuth({
  metadata: github,
  client: { clientId: 'Iv1.abc', redirectUri: 'https://app.example.com/auth/callback/github', scope: 'read:user' },
  flows,
  redirect: (url) => location.assign(url),
})
```

  For another OAuth-only provider, `oauth2(issuer, authorizeUrl, tokenUrl)` builds the metadata.
- **Refresh keeps what was verified, and cannot add an identity.** A refresh without an ID token keeps the verified claims and the logout hint. An ID token arriving on a session that signed in without one ends it with `subject_changed`, a check that runs before verification, so an unreachable key set cannot turn it into a kept session.
- **Deadlines.** On the web, discovery, the key fetch, the code exchange, refresh and revocation each fail with the new `timeout` code after `timeoutMs` (default 30,000 ms), response body included. Set it with `createAuth({ timeoutMs })` or `useOidc({ timeoutMs })`.

## The same rule on iOS and Android

The rule is only as good as its weakest platform, so the iOS and Android containers apply the same ID-token requirement and the same discovery rule. A session stored by an earlier version with no verified subject under an `openid` scope is no longer restored at launch: the record is removed and the user signs in again. (It is removed on the device; its refresh token is not revoked at the provider, and stays valid there until it expires.)

On deadlines the platforms differ, and we say so: `timeoutMs` is a web option. The default iOS and Android transports already time out after 30 seconds without data, and that is now reported as `timeout` too, but a response that trickles in can take longer in total on native.

## Upgrading

If a provider you set up for OpenID Connect now fails with `missing_id_token`, its client is registered for plain OAuth there: fix the registration, or drop `openid` from the scope. A plain OAuth 2.0 provider is configured with `metadata`, not `issuer`.

`@pyreon/auth` is on npm. Its docs walk through every step of a sign-in and every error code: [pyreon.dev/docs/auth](https://pyreon.dev/docs/auth). If you find a shape of response we should refuse and do not, [open an issue](https://github.com/pyreon/pyreon/issues).
