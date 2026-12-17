---
title: "Five security questions to ask about your frontend stack"
description: "Five questions about cross-visitor data, dependency advisories, device tokens, third-party requests and sign-in, each with a check you can run on your own app."
date: 2026-12-23
slug: five-security-questions-for-your-frontend-stack
tags: [security, cto, engineering-management, webdev]
cover: /blog/covers/five-security-questions-for-your-frontend-stack.png
---

Security reviews of web apps tend to look at the backend: the API, the database, the auth server. The frontend stack gets a dependency scan and a Content-Security-Policy, and the review moves on.

But a modern frontend renders on your server, stores tokens on your users' phones, and decides which third parties every visitor's browser talks to. Here are five questions worth asking of any stack, with a check you can run on your own app this week, and what the answer looks like in Pyreon 0.56. Each one comes from a weakness we found in our own code or defaults and changed for 0.56, so the answers include what is still open.

## 1. Can one visitor's data reach another on the server?

**Why it matters.** A server evaluates a module once and serves every request from it. A cache, client or store created at the top of a module is shared by every visitor. If a fetcher reads the visitor's cookie and the cache key does not name the visitor, the second visitor can get the first one's data. Nothing errors.

**Check your app.**

- Search server-run code for module-level state: `new Map()`, a query client, a store, `let cache =`.
- For each one, ask who else the process serves.
- Render the same page with two different session cookies and assert the second page does not contain the first user's name. Do it with a warm cache.

**In Pyreon 0.56.** A `QueryClient` from `@pyreon/query` is request-scoped on the server: during a request, every call runs on that request's own client, which starts empty and is cleared when the request ends. Apps that created the client at module scope, as our own starter did, are covered by upgrading. API routes, server actions and middleware run in a request scope of their own as well ([#5067](https://github.com/pyreon/pyreon/pull/5067), also in 0.56). Pyreon 0.57 extends the same isolation to cookies, theme, locale and error handlers ([#5129](https://github.com/pyreon/pyreon/pull/5129)). Pyreon 0.58 closes the gap that was still open: a route loader that reads `ctx.request` now marks its page per-visitor, so ISR neither stores nor serves it, whatever the `cacheKey` ([#5171](https://github.com/pyreon/pyreon/pull/5171)). The full story is in [One visitor's data must never reach another](https://pyreon.dev/blog/one-visitors-data-must-never-reach-another).

## 2. What happens when an advisory lands in a dependency you already have?

**Why it matters.** Advisories are published against packages already in your lockfile, on their own schedule. A CI rule that fails every pull request on any advisory turns all of them red at once. A rule that never fails lets a high advisory sit in `main`.

**Check your app.**

- List every lockfile in the repository, not only the root one: tool folders, examples and benchmark apps have their own.
- Check what your CI does with an advisory that is already on the base branch.
- For each open advisory, write down where it is, how it would be fixed, and who is exposed.

**In Pyreon 0.56.** A pull request fails on a high advisory it introduces and warns on one that is already on the base; `main` and releases fail on every known high advisory, except one that no published version fixes yet, which can be accepted with a written record for at most 30 days. The 0.56 dependency work took the repository to zero open Dependabot alerts on 7 December 2026, and each advisory we left in place is documented with its reason. How that works, and how to copy it: [Keeping a 0.x framework's dependencies clean](https://pyreon.dev/blog/keeping-a-0x-frameworks-dependencies-clean).

## 3. Where do tokens live on a device, and do they follow a backup?

**Why it matters.** A refresh token stored on a phone is a long-lived credential. On iOS, a Keychain item's accessibility class decides whether it can be restored from a backup onto another device. The common default allows it.

**Check your app.**

- Find where your mobile app stores session and refresh tokens.
- On iOS, read the accessibility class each item is written with. Classes ending in `ThisDeviceOnly` never leave the device.
- On Android, check that secrets are encrypted under a Keystore key and excluded from backup.

**In Pyreon 0.56.** `useSecureStorage` on iOS writes with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` by default and upgrades items an older version wrote, in place, on the next read or write. The upgrade is tested against a real Keychain on an iOS Simulator in a required CI check. On Android, secrets are ciphertext under an AndroidKeyStore key, which is never backed up. Pyreon's native targets are experimental as a whole; the default and the opt-out back to the old class are device-tested, while the `whenUnlocked` and `whenPasscodeSet` classes are not yet.

## 4. Which third parties does every page call without asking?

**Why it matters.** Each request to a font CDN, analytics script or widget host sends the visitor's IP address and the page they are on to someone else. A German regional court held in 2022 that passing a visitor's IP address to Google through Google Fonts without consent violated the visitor's rights. One court and one case, but the engineering question is general: do you know every host your pages contact?

**Check your app.**

- Search the production build, not the dev server: `grep -rE "fonts\.(googleapis|gstatic)\.com" dist/`, and the same for every third-party host you expect.
- Build with the network cut off and see whether the build passes with a CDN link in it.
- Open the live site's network panel and filter by domain.

**In Pyreon 0.56.** `@pyreon/zero`'s font plugin self-hosts Google Fonts at build time. When the download fails after retries, the build now fails instead of quietly linking the Google CDN; the fallback to the CDN still exists, but only when you choose it. One thing we document rather than hide: the dev server links the CDN for a fast start, so your own browser contacts Google during development. Details on the [images and fonts page](https://pyreon.dev/docs/images-and-fonts).

## 5. Does your sign-in verify who the user is, every time?

**Why it matters.** In OpenID Connect the ID token is the signed statement of who signed in. A client that verifies it only "if present" accepts a token response without one, skips the nonce check, and signs the user in with no verified identity. A request to the identity provider with no deadline can leave a sign-in or a refresh waiting forever.

**Check your app.**

- Find where your client handles the token response. If the scope includes `openid`, a missing ID token must fail the sign-in.
- Check that the nonce is compared on every sign-in.
- Treat the provider's discovery document as network input: a document without `jwks_uri` should stop the sign-in.
- Put a deadline on every request to the provider, response body included.

**In Pyreon 0.56.** `@pyreon/auth` (Experimental) fails an `openid` sign-in without an ID token with `missing_id_token`, refuses a discovery document without `jwks_uri`, and applies a deadline to every request to the provider on the web, 30 seconds by default, through `timeoutMs`. iOS and Android apply the same ID-token rule; their deadline is the platform transport's idle timeout, not `timeoutMs`.

## What these answers are, and are not

They are fixes we shipped, each with tests, and a list of what remains open. They are not an audit: Pyreon has had no external security audit or penetration test, and nothing here claims one. Weigh the answers with two more facts: Pyreon is pre-1.0, so a minor release can break an API, and it has a single maintainer. Treat the five questions as your own review, run against your app, whatever it is built with.

If you find a vulnerability in Pyreon, report it privately through [GitHub security advisories](https://github.com/pyreon/pyreon/security/advisories/new); [SECURITY.md](https://github.com/pyreon/pyreon/blob/main/SECURITY.md) says which versions get fixes and how fast to expect an answer. To start from the safe defaults, run `npm create @pyreon/zero@latest`, or move an existing app with `pyreon upgrade --to 0.56.0 --write`.
