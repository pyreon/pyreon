import { isUnsafeUrl } from '@pyreon/core'
import { normaliseTarget } from './redirect'

/**
 * Type-safe route paths + external-link classification for `<Link>`.
 *
 * ── Type safety ────────────────────────────────────────────────────────────
 * `RegisteredRoutes` is an EMPTY, augmentable interface. By default it has no
 * keys, so `RoutePath` widens to `string` — the router package is fully usable
 * with no codegen and no typed routes (backward-compatible). When a build step
 * (e.g. `@pyreon/zero`'s `typedRoutes: true`) emits a `.d.ts` that AUGMENTS
 * `RegisteredRoutes` with one key per real route, `RoutePath` narrows to that
 * union and `<Link to>` gains:
 *   - autocomplete of every route path
 *   - a REAL type error on a typo (`to="/rezume"` → TS2820 "did you mean …")
 *   - dynamic `string` values still accepted with NO cast
 *   - external URLs (`https://…`, `mailto:`, `#hash`, …) still accepted
 * all at once — via the generic `Link<const T>` + {@link CheckHref}. This
 * is a strict superset of a plain `to: string`; nothing that compiled before
 * stops compiling.
 *
 * ── External links ─────────────────────────────────────────────────────────
 * `<Link>` inspects `to` at runtime ({@link classifyHref}) and, for
 * external URLs, renders a plain `<a target="_blank" rel="noopener noreferrer">`
 * (full browser navigation, not client-side routing) — the security-safe
 * default. Same-origin absolute URLs are treated as internal by default
 * (client-nav), configurable per-router ({@link LinkConfig}) and overridable
 * per-link (`external` / `target` / `rel` props).
 */

/**
 * Augmentable registry of known route paths. Empty by default (→ `RoutePath`
 * is `string`). A codegen step augments it:
 *
 * @example
 * declare module '@pyreon/router' {
 *   interface RegisteredRoutes {
 *     '/': Record<string, never>
 *     '/resume': Record<string, never>
 *   }
 * }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegisteredRoutes {}

/**
 * The union of registered route paths, or `string` when none are registered
 * (no typed routes → the historical untyped behaviour, unchanged).
 */
export type RoutePath = keyof RegisteredRoutes extends never
  ? string
  : keyof RegisteredRoutes & string

/** The params of a registered route path (`{ id: string }` for `/posts/:id`). */
export type RouteParams<P extends RoutePath> = P extends keyof RegisteredRoutes ? RegisteredRoutes[P] : Record<string, string>

/** Autocompletes the registered paths, and still takes any `string`. */
export type RouteHref = RoutePath | (string & {})

/**
 * Turn a route PATTERN's `:param` segments into `${string}` so a CONCRETE path
 * matches the pattern:
 *   - `/posts/:id`      → `` `/posts/${string}` ``      (so `/posts/42` matches)
 *   - `/a/:x/b/:y`      → `` `/a/${string}/b/${string}` ``
 *   - `/about`          → `/about` (no params, unchanged)
 *
 * Without this, a registry key like `/posts/:id` would only accept the literal
 * string `"/posts/:id"` and reject `"/posts/42"` — the concrete path apps
 * actually navigate to. Distributes over a union of patterns.
 */
export type InterpolateRoute<P extends string> = P extends `${infer Pre}:${string}/${infer Rest}`
  ? `${Pre}${string}/${InterpolateRoute<Rest>}`
  : P extends `${infer Pre}:${string}`
    ? `${Pre}${string}`
    : P

/**
 * String shapes that are UNAMBIGUOUSLY external (or non-route) and must NOT be
 * typo-checked against {@link RoutePath}: any URL with a scheme, a
 * protocol-relative URL, a `mailto:`/`tel:`/`sms:` handler, or a bare `#hash`
 * anchor. A literal matching one of these is accepted as-is by {@link CheckHref}.
 */
export type ExternalHref =
  | `${string}://${string}` // http(s)://, ftp://, custom scheme with authority
  | `mailto:${string}`
  | `tel:${string}`
  | `sms:${string}`
  | `//${string}` // protocol-relative
  | `#${string}` // same-page hash anchor

/**
 * The `to` validator for the generic `<Link>` (and, with an explicit
 * `Routes` argument, any other route-aware link — e.g. `@pyreon/zero`'s
 * `<Link>` binds it to zero's own registry):
 *   - a dynamic `string` variable → accepted as-is (no cast needed)
 *   - a literal that IS a registered route (incl. a concrete path matching a
 *     `:param` pattern via {@link InterpolateRoute}) → accepted
 *   - a literal that is an external URL / mailto / hash → accepted
 *   - a literal that LOOKS like an internal path but isn't registered →
 *     collapses to `Routes`, producing a "not assignable, did you mean …"
 *     error at the call site.
 *
 * `Routes` defaults to this package's {@link RoutePath}. When no routes are
 * registered `Routes` is `string`, so every branch returns `T` and this is
 * transparently permissive.
 */
export type CheckHref<T extends string, Routes extends string = RoutePath> = string extends T
  ? T
  : T extends InterpolateRoute<Routes>
    ? T
    : T extends ExternalHref
      ? T
      : Routes

/** Per-router configuration for `<Link>` external-link handling. */
export interface LinkConfig {
  /**
   * How to treat a SAME-ORIGIN absolute URL (`https://this-site.com/about`):
   *   - `'internal'` (default) — strip to its path and client-navigate.
   *   - `'external'` — treat as external (full navigation, new-tab eligible).
   */
  sameOriginAbsolute?: 'internal' | 'external'
  /** External links open in a new tab (`target="_blank"`). Default `true`. */
  externalNewTab?: boolean
  /**
   * `rel` applied to external new-tab links. Default `'noopener noreferrer'`
   * (prevents `window.opener` hijacking + strips the referrer).
   */
  externalRel?: string
}

/**
 * How a `to` value should navigate:
 *   - `internal`  — client-side router navigation.
 *   - `external`  — full browser navigation, new-tab eligible (http(s) to
 *                   another origin, or protocol-relative).
 *   - `hash`      — same-page anchor (`#section`) → browser scroll.
 *   - `protocol`  — `mailto:` / `tel:` / `sms:` / other scheme → plain `<a>`.
 *   - `unsafe`    — a script URL (`javascript:`, `vbscript:`, `data:`) → no
 *                   `href`, no navigation.
 */
export type LinkKind = 'internal' | 'external' | 'hash' | 'protocol' | 'unsafe'

const ABS_HTTP_RE = /^https?:\/\//i
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i

function currentOrigin(): string {
  return typeof location !== 'undefined' && location.origin ? location.origin : ''
}

/**
 * Classify a `to` value into a {@link LinkKind}. Pure + SSR-safe (falls back to
 * treating same-origin-undecidable absolutes as external when there's no
 * `location`). The `sameOriginAbsolute` policy only affects absolute http(s)
 * URLs whose origin matches the current page.
 */
export function classifyHref(to: string, config?: LinkConfig): LinkKind {
  if (!to) return 'internal'
  // Judge the address as the browser reads it.
  const t = normaliseTarget(to)
  if (t[0] === '#') return 'hash'
  // The renderers refuse a script URL too (`isUnsafeUrl` at every URL sink);
  // naming it here keeps a link from rendering a dead anchor in silence, and
  // from ever treating it as a navigation.
  if (isUnsafeUrl(t)) return 'unsafe'
  // Any two leading slashes or backslashes introduce a HOST (`//host`,
  // `\\host`, `/\host`, `\/host`). `external` is the safe verdict: a ctrl-click
  // never reaches the click handler, so an `internal` one would land there.
  // A single leading backslash is a path separator and stays internal.
  if (/^[/\\]{2}/.test(t)) return 'external'
  if (ABS_HTTP_RE.test(t)) {
    const origin = currentOrigin().toLowerCase()
    const lower = t.toLowerCase()
    const sameOrigin = origin !== '' && (lower === origin || lower.startsWith(`${origin}/`))

    return sameOrigin && config?.sameOriginAbsolute !== 'external' ? 'internal' : 'external'
  }

  // `mailto:`, `tel:`, `sms:`, `ftp:`, a custom scheme: the browser's.
  return SCHEME_RE.test(t) ? 'protocol' : 'internal'
}

/**
 * The router path of an internal link: the value as the browser reads it (see
 * {@link classifyHref}), with the origin of an absolute or protocol-relative
 * URL dropped (`https://this-site.com/about?x#y` → `/about?x#y`).
 */
export function toRouterPath(to: string): string {
  const t = normaliseTarget(to)
  if (!/^(https?:)?[/\\]{2}/i.test(t)) return t
  try {
    const u = new URL(t, 'http://localhost')

    // One leading slash: a path that starts with two would be read as a host.
    return u.pathname.replace(/^\/+/, '/') + u.search + u.hash
  } catch {
    return '/'
  }
}
