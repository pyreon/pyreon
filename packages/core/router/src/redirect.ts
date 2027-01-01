import { _markFlowControl } from '@pyreon/reactivity/internal'

// ─── Redirect symbol + throw ────────────────────────────────────────────────

const REDIRECT = Symbol.for('pyreon.redirect')

/** Standard redirect status codes. 307/308 preserve the request method, 302/303 don't. */
export type RedirectStatus = 301 | 302 | 303 | 307 | 308

interface RedirectInfo {
  url: string
  status: RedirectStatus
}

/**
 * Throw inside a route loader, a guard, route middleware or a route's own
 * `redirect` function to redirect the navigation server-side (during SSR
 * returns a 302/307 `Location:` response) and client-side (during CSR triggers
 * `router.replace()` before the layout renders). In all but a loader it is the
 * same as returning the path.
 *
 * The auth-gate use case: replaces the fragile `onMount + router.push()`
 * workaround. `onMount` doesn't fire reliably under nested-layout dev SSR +
 * hydration — so the layout renders briefly before the push happens, leaking
 * authenticated UI to unauthenticated users. `redirect()` runs in the loader
 * BEFORE the layout's component is invoked, so the unauthenticated UI never
 * mounts in the first place.
 *
 * @example
 * ```ts
 * // src/routes/account.server.ts: runs on the server, for the first page and for a click
 * export const serverLoader = async ({ request }) => {
 *   const session = await getSession(request)
 *   if (!session) redirect('/login')
 *   return { user: session.user }
 * }
 * ```
 *
 * @param url - Target URL. A same-origin path (`/login`) is an SPA navigation;
 *   an explicit `http(s)://…` URL is a real CROSS-ORIGIN navigation on BOTH the
 *   server (a `Location:` header) and the client (a `window.location` nav) — so
 *   VALIDATE an untrusted / user-supplied value (e.g. a `?next=` param) against an
 *   allowlist first, or it is an open redirect. Protocol-relative (`//host`) and
 *   non-`http(s)` schemes (`javascript:` …) are refused and routed to `/`.
 * @param status - HTTP redirect status. Default `307` (Temporary Redirect, method-preserving).
 *   Use `301`/`308` for permanent moves, `302`/`303` to force GET on the target.
 */
export function redirect(url: string, status: RedirectStatus = 307): never {
  const err = new Error(`Redirect to ${url}`)
  ;(err as unknown as Record<symbol, RedirectInfo>)[REDIRECT] = { url, status }
  _markFlowControl(err)
  throw err
}

/** Classification of a redirect target — see {@link classifyRedirectTarget}. */
export type RedirectClass =
  | { kind: 'internal'; url: string }
  | { kind: 'external'; url: string }
  | { kind: 'block'; url: string }

/**
 * Classify a redirect / navigation target, SHARED by the client router and the
 * SSR handler so both agree on what a target means (the two used to disagree —
 * the client rewrote every absolute URL to `/`, silently breaking the documented
 * cross-origin `redirect('https://…')`, while the server emitted it verbatim).
 *
 *  - `external`  — an explicit `http(s)://…` URL: an intentional CROSS-ORIGIN
 *    navigation. On the client this is a real `window.location` navigation; on
 *    the server it becomes a `Location:` header. **The target is trusted to the
 *    caller** — validate an untrusted `?next=` / user-supplied value against an
 *    allowlist before passing it, exactly as with any framework's redirect.
 *  - `block`     — a target whose leading run of AUTHORITY DELIMITERS introduces
 *    a host (`//host`, and equally `\\host` / `/\host` / `\/host` — the URL
 *    parser treats `\` as `/` there; all four are open-redirect obfuscation
 *    vectors) or any non-`http(s)` scheme (`javascript:`, `data:`,
 *    `vbscript:`, `mailto:`, …). Never a valid navigation target; routed to `/`.
 *  - `internal`  — a same-origin path; handled by the router as an SPA nav.
 */
/**
 * Normalise a target the way a URL parser does, BEFORE classifying it.
 *
 * This is the load-bearing half of the guard. A classifier that inspects the
 * raw string is answering a different question from the one the browser will
 * ask: the WHATWG URL parser preprocesses its input first, so the string that
 * gets a scheme and an origin is not the string we were handed. Two steps, and
 * `String.prototype.trim()` covers neither completely:
 *
 *  1. **Strip leading/trailing C0 controls and space.** `trim()` removes
 *     Unicode whitespace but only five of the C0 controls (tab, LF, VT, FF,
 *     CR) — so `"\u0000//evil.com"` kept its prefix, did not start with `//`,
 *     and was classified INTERNAL. The browser strips the NUL and follows the
 *     protocol-relative URL to another origin.
 *  2. **Remove ALL ASCII tab and newline, anywhere in the input.** This one
 *     `trim()` cannot reach at all, because the character is in the middle:
 *     `"/<TAB>/evil.com"` was classified internal and resolves to
 *     `https://evil.com/`, and `"java<TAB>script:alert(1)"` was classified
 *     internal and resolves to a live `javascript:` URL.
 *
 * Both were verified against the platform's own URL parser rather than argued
 * from the spec text — see `redirect-normalisation.test.ts`.
 *
 * The normalised value is what the classifier inspects AND what it returns, so
 * the string we judged is the string that ships. Returning the original was the
 * second half of the bug: even a correct verdict would have handed the caller
 * back the bytes that produce a different one.
 */
export function normaliseTarget(target: string): string {
  // Step 2 first, because it is the one a regex expresses safely: a character
  // class with no quantifier scans linearly and cannot backtrack.
  const s = target.replace(/[\t\n\r]/g, '')

  // Step 1 is an INDEX WALK, deliberately not a regex. The obvious spelling —
  // `/^[\u0000-\u0020\s]+|[\u0000-\u0020\s]+$/g` — is a polynomial ReDoS:
  // the two alternatives are quantified over an AMBIGUOUS class (`\u0000-\u0020`
  // already contains every character `\s` adds below U+0080), so on a long run
  // of matching characters the engine retries the `$`-anchored branch from
  // every position. This function's input can be attacker-supplied — a `?next=`
  // parameter is the canonical case — which is exactly the reachability that
  // makes it a denial of service rather than a curiosity. CodeQL flagged it.
  //
  // `<= 0x20` is not an approximation: the URL parser strips "C0 control or
  // space", which is U+0000–U+001F plus U+0020, and nothing else. Dropping `\s`
  // therefore makes this MORE faithful, not less — a leading U+00A0 is not
  // stripped by a browser either, so it stays part of the path.
  let start = 0
  let end = s.length
  while (start < end && s.charCodeAt(start) <= 0x20) start++
  while (end > start && s.charCodeAt(end - 1) <= 0x20) end--
  return s.slice(start, end)
}

/**
 * Classify a redirect target: `external` (an http(s) URL), `internal` (a
 * same-origin path) or `block` (anything else). A blocked target is reported
 * in development; `outcome` says what the caller does instead (default: the
 * router's own `Redirecting to "/" instead.`).
 */
export function classifyRedirectTarget(target: string, outcome?: string): RedirectClass {
  const t = normaliseTarget(target)
  if (/^https?:\/\//i.test(t)) return { kind: 'external', url: t }
  // A leading run of AUTHORITY DELIMITERS, not just the `//` spelling. The
  // WHATWG URL parser treats `\` as a synonym for `/` in a special scheme's
  // authority position, so the prefix that introduces a HOST is any TWO
  // characters drawn from `[/\]` in any order: `//host`, `\\host`, `/\host`
  // and `\/host` ALL resolve to `https://host/`. Blocking the CLASS rather than
  // the four spellings also covers every longer run (`///host`, `//\host`,
  // `/\\host`, …), which resolve off-origin identically.
  //
  // A SINGLE leading delimiter is NOT an authority, and this boundary was read
  // off the parser rather than assumed: `\evil.com` resolves to
  // `<origin>/evil.com` and a bare `\` to `<origin>/` — exactly like their `/`
  // twins — so one character stays `internal`. Interior backslashes are path
  // separators (`/a\b` → `<origin>/a/b`) and are likewise left alone.
  //
  // `{2}` with no `+` is deliberate: anchored and fixed-length, it cannot
  // backtrack, so it keeps the linear-time property the normalisation above
  // exists to preserve. "Two or more" needs no quantifier — a run of three
  // delimiters still begins with two.
  if (/^[/\\]{2}/.test(t)) return blocked(target, outcome, 'it begins with an authority delimiter (`//`, `\\\\`, `/\\` or `\\/`), which the URL parser reads as the start of a HOST')
  // Any other explicit scheme (javascript:, data:, mailto:, tel:, …) is not a
  // navigation target — block it. A bare path has no leading `scheme:`.
  if (/^[a-z][a-z0-9+.-]*:/i.test(t))
    return blocked(target, outcome, 'it carries an explicit scheme, and only `http:`/`https:` are navigable')
  return { kind: 'internal', url: t }
}

/**
 * Build a `block` verdict AND say so in dev.
 *
 * A blocked target is silently rewritten to `/`, which is the right runtime
 * behaviour and a miserable debugging experience: the redirect "works", the
 * user lands on the home page, and nothing anywhere connects that to the target
 * that was written. The commonest way to meet it is not an attack at all — a
 * legitimately-intended protocol-relative CDN URL (`//cdn.example.com/x`) is
 * indistinguishable from the open-redirect vector and blocks the same way.
 *
 * Dev-only, and gated with the bare `process.env.NODE_ENV` check rather than a
 * `__DEV__` alias so bundlers actually fold it (see `no-process-dev-gate`).
 */
function blocked(target: string, outcome: string | undefined, why: string): RedirectClass {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      `[Pyreon] Blocked redirect target ${JSON.stringify(target)} — ${why}. ${outcome ?? 'Redirecting to "/" instead.'} ` +
        'Use a root-relative path ("/dashboard") for an in-app redirect, or an absolute `https://` URL to leave the site.',
    )
  }
  return { kind: 'block', url: '/' }
}

/**
 * Server-safe redirect target: `external`/`internal` pass through, everything
 * else → `/`. The value is always a valid `Location` header: whatever a header
 * cannot carry (a control character, a space, anything outside ASCII) is
 * percent-encoded, exactly as the browser's URL parser would encode it, so it
 * names the same URL. Existing percent-escapes are kept.
 *
 * `base` is the app's base path (`/app` or `/app/`). A path of the app gets it
 * in front, as the router does in the browser: `/login` is `/app/login`, and a
 * blocked target leads to `/app/`. Another origin stays as it is, and so does
 * a path that has the base already. Do not pass it for a target that the
 * router follows in the browser, or one whose base was removed before.
 */
export function safeRedirectLocation(target: string, base = ''): string {
  // One code point at a time (`u`); a lone surrogate has no UTF-8 form, and
  // the URL parser encodes it as U+FFFD.
  const location = classifyRedirectTarget(target).url.replace(/[^\x21-\x7e]/gu, (ch) =>
    encodeURIComponent(/[\ud800-\udfff]/u.test(ch) ? '\ufffd' : ch),
  )
  // A single `\` starts a path too, see `classifyRedirectTarget`.
  if (!/^[/\\]/.test(location) || pathInBase(location, base) !== null) return location

  return withoutSlash(base) + location
}

/**
 * The counterpart of {@link safeRedirectLocation}, for a target that a server
 * hands to the router in the browser (the result of an action, the data of a
 * page): the router puts the base in front itself, so a base that the target
 * has already goes. `redirect('/login')` and `redirect('/app/login')` then mean
 * the same page however a server's answer is delivered.
 *
 * What is left is checked again: `/app//host` is a path, `//host` is not.
 *
 * @internal
 */
export function _redirectForRouter(target: string, base: string): string {
  const location = safeRedirectLocation(target)
  const path = pathInBase(location, base)

  return path === null ? location : safeRedirectLocation(path)
}

/**
 * What a guard in the browser answers when the server has to send `path` (the
 * base in front) as a document: its whole address, which the router loads. A
 * redirect goes to web addresses only, so an app shell (`tauri://localhost`)
 * is sent there directly.
 *
 * @internal
 */
export function _asDocument(path: string): string | false {
  // pyreon-lint-disable-next-line pyreon/no-window-in-ssr -- guards of the client entries, which run in the browser
  const page = window.location
  if (page.origin.startsWith('http')) return page.origin + path
  page.assign(path)

  return false
}

function withoutSlash(base: string): string {
  return base.endsWith('/') ? base.slice(0, -1) : base
}

/** `location` without the `base` in front, or `null` when it does not have it (`/application` under `/app`). */
function pathInBase(location: string, base: string): string | null {
  const prefix = withoutSlash(base)
  if (prefix === '' || !location.startsWith(prefix)) return null
  const rest = location.slice(prefix.length)
  // The URL parser reads `\` as `/`.
  if (/^[/\\]/.test(rest)) return rest

  return rest === '' || rest.startsWith('?') || rest.startsWith('#') ? `/${rest}` : null
}

/** Check if an error is a RedirectError thrown by `redirect()`. */
export function isRedirectError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as Record<symbol, unknown>)[REDIRECT] === 'object'
  )
}

/**
 * Extract the redirect URL and status from a thrown RedirectError. Returns
 * `null` if `err` isn't a RedirectError. Used by the router's loader-runner
 * (CSR) and the SSR handler to convert the thrown error into the right kind
 * of response (a `router.replace()` call or a `302`/`307` Response).
 */
export function getRedirectInfo(err: unknown): RedirectInfo | null {
  if (!isRedirectError(err)) return null
  return (err as Record<symbol, RedirectInfo>)[REDIRECT] ?? null
}
