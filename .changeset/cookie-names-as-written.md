---
'@pyreon/zero': patch
'@pyreon/storage': patch
'@pyreon/server': patch
'@pyreon/create-zero': patch
---

A cookie is read by its name exactly as the browser has it.

- Only spaces and tabs around a name are ignored, as in browsers. Any other character belongs to the name, so a cookie whose name starts with a no-break space is a different cookie. This holds for zero's signed cookies (sessions, preview mode) and locale cookie, for `useCookie`, for the session cookie of the `dashboard` template, and for how `@pyreon/server` matches the cookies a request sets with those its answer sets.
- `useCookie` still decodes a percent-encoded name. A start like `__Host-` or `__Secure-` counts only when the cookie was written with it, unencoded.
- When a request has several cookies with one name, the first one is used everywhere. The locale cookie and `useCookie` used the last one. Browsers send the cookie with the longest path first.

An app scaffolded from the `dashboard` template keeps its own copy of `src/lib/session-cookie.ts`. To get the same behaviour, change the line in `readSessionId` to:

```ts
const raw = new RegExp(`(?:^|;)[ \\t]*${SESSION_COOKIE}[ \\t]*=([^;]+)`).exec(cookie)?.[1]
```
