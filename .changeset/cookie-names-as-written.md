---
'@pyreon/zero': patch
'@pyreon/storage': patch
'@pyreon/server': patch
'@pyreon/create-zero': patch
---

A cookie is read by its name exactly as the browser has it.

- Only spaces and tabs around a name or a value are ignored, as in browsers. Any other character belongs to it, so a cookie whose name starts with a no-break space is a different cookie. This holds for zero's signed cookies (sessions, preview mode) and locale cookie, for `useCookie`, for the session cookie of the `dashboard` template, and for how `@pyreon/server` matches the cookies a request sets with those its answer sets.
- `useCookie` still decodes a percent-encoded name. A start like `__Host-` or `__Secure-` counts only when the cookie was written with it, unencoded.
- When a request has several cookies with one name, the first one is used. The locale cookie and `useCookie` used the last one. The locale cookie skips an empty or undecodable value and takes the next one.

**Check this if your app changed the `domain` or `path` of a `useCookie` cookie.** Browsers send the cookie with the longest path first and, with equal paths, the older one. So an app that moved from a cookie with a `domain` to one without can keep reading the old value on the next page load, also after `useCookie(...).set()`. Delete the old cookie, with the `domain` and `path` it was set with:

```ts
document.cookie = 'locale=; max-age=0; path=/; domain=example.com'
```

An app scaffolded from the `dashboard` template keeps its own copy of `src/lib/session-cookie.ts`. To get the same behaviour, change the line in `readSessionId` to:

```ts
const raw = new RegExp(`(?:^|;)[ \\t]*${SESSION_COOKIE}[ \\t]*=[ \\t]*((?:[^;]*[^; \\t])?)`).exec(cookie)?.[1]
```
