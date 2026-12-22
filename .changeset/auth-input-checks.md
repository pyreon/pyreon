---
'@pyreon/auth': patch
---

Stricter input checks. Nothing new to call; code that passes valid values keeps working.

- **`createGuard`:** `session` and `allow` are synchronous. A Promise from either is a type error for `session`, and throws `AuthError` `async_guard` at run time: await the session first and return the result. `allow`, when given, lets the user through only when it returns `true`.
- **Flow binding cookie:** `readFlowBinding` and `createFlowBinding` compare the cookie name exactly; only spaces and tabs around it are skipped.
- **Callback order:** `handleCallback` checks the binding and the pending flow before it makes a request to the provider. When the provider cannot be reached at that point, the flow is kept and the callback can be retried. The key a flow is stored under no longer depends on a trailing slash in the issuer; a sign-in that is in progress during the upgrade has to be started again if the configured issuer ends with one.
- **Numeric options** are checked when they are set, and throw `AuthError` `invalid_option` for `NaN`, a non-number or a value out of range: `skew` (up to 600 seconds), `maxAge` and `now` of `verifyIdToken`; `max`, `windowMs` and `maxKeys` of `createAttemptLimiter`; `maxAgeMs` and `minRefreshMs` of the key cache; `window` (up to 10 steps), `now` and `lastUsedStep` of `verifyTotp`; `maxAge` of `signSession`; `signCount` of `verifyAssertion`.
- **Passkeys:** `verifyAssertion` and `verifyRegistration` refuse an empty expected challenge.
- **`verifyIdToken`** accepts ID tokens only, on web, iOS and Android: a token whose header `typ` names another type (`at+jwt`, `logout+jwt`, …) or that carries an `events` claim is `bad_token`.
- **`handleCallback` on iOS and Android** acts on the answer to a pending sign-in only. For any other URL (an unknown, used or expired `state`, another provider or another address) a session or a sign-in in flight stays as it is, and a signed-out instance reports the reason in `error`.
