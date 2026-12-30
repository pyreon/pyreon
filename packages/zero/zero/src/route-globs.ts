/**
 * The glob language of `zero({ routeRules })` keys: `*` is one path segment,
 * `**` any depth. Separate from `route-modes.ts` so the request pipeline does
 * not load the build-table code with it.
 */
import { matchWildcards } from './wildcards'

/** The segments of a glob or a path: empty ones say nothing. */
export const globSegments = (path: string): string[] => path.split('/').filter(Boolean)

/**
 * A name in the path of a request as a person reads it. One that does not decode counts as it is written. Two signs stay
 * encoded, so that no two names have the same text: `%` is `%25`, and a `/` in a name is `%2F`, no segment boundary.
 * Reading a text again changes nothing.
 */
export function readableName(name: string): string {
  if (!name.includes('%')) return name
  let text = name
  try {
    text = decodeURIComponent(name)
  } catch {
    // As it is written.
  }

  return text.replaceAll('%', '%25').replaceAll('/', '%2F')
}

/**
 * {@link readableName} for a name that an app wrote. It has one form for `é`, the one that keyboards and browsers send
 * (NFC); the name of a file can have the other. The address of a request is compared as it came. Look for the signs of a
 * pattern (`*`, `:id`) BEFORE this: `%2A` is a name.
 */
export const ownName = (name: string): string => readableName(name).normalize('NFC')

/**
 * The path of a request as a person writes it: each name read, and no empty segment inside. THE form in which it is compared
 * with what an app wrote (a key of `routeRules`, a pattern of a middleware), which {@link ownPath} reads.
 */
export const readablePath = (pathname: string): string => pathname.replace(/\/{2,}/g, '/').split('/').map(readableName).join('/')

/** {@link readablePath} for a path that an app wrote. */
export const ownPath = (path: string): string => readablePath(path).normalize('NFC')

/** `path` for `matchGlob`, in which `*` and `?` of a name are not the ones of a pattern. */
export const withoutWildcards = (path: string): string => path.replaceAll('*', '%2A').replaceAll('?', '%3F')

/** `path` for the rules of a page: `/a/index.html` is the file that `/a` is served from. */
export const pagePath = (path: string): string => readablePath(path).replace(/\/index\.html$/, '') || '/'

/** The segments of a key: names as a person reads them, `*` and `**`. */
export const keySegments = (glob: string): string[] => globSegments(ownPath(pagePath(glob)))

/** One segment (`*`) / any-depth (`**`) glob match against a path (from {@link readablePath}). Pure. */
export function matchesRouteGlob(glob: string, path: string): boolean {
  // A route-pattern param segment (`:slug`) in `path` is a concrete segment
  // here: only wildcards match it.
  return matchWildcards(keySegments(glob), globSegments(path), '**', (wanted, segment) => wanted === '*' || wanted === segment)
}

/**
 * {@link matchesRouteGlob} for a path a file is served at: a glob that names
 * the page names its file (`/a/index.html`, `/a.html`) as well.
 */
export function matchesServedPath(glob: string, path: string): boolean {
  if (matchesRouteGlob(glob, path)) return true
  if (!path.endsWith('.html')) return false

  return (
    matchesRouteGlob(glob, path.slice(0, -'.html'.length)) ||
    (path.endsWith('/index.html') && matchesRouteGlob(glob, path.slice(0, -'/index.html'.length)))
  )
}

/** What each segment that is a name or `*` counts, and what a name counts more. Both are more than a path has segments. */
const SEGMENT = 1e6
const NAME = 1e3
/** A key without a wildcard is above every pattern, however long the pattern is. */
const EXACT = 1e12

/**
 * Where a key stands among the ones that match the same path, higher first. Pure.
 *
 * One without wildcards names its page, so it is before every pattern: `/a/*` is for the file `/a/index.html` that `/a` is
 * served from, too. Of two patterns the one with more segments that are a name or `*` is first, then the one with more
 * names. `**` can stand for nothing, so it only counts against its pattern, once between two names.
 *
 * So a pattern whose paths are all paths of another is above it, and two for the same paths are equal. The files of the
 * hosts need that as well: there the narrower rule comes last.
 */
export function ruleSpecificity(glob: string): number {
  let score = 0
  let isExact = true
  let isOpen = false
  for (const segment of keySegments(glob)) {
    if (segment === '**') {
      if (!isOpen) score -= 1
      isOpen = true
    } else {
      score += segment === '*' ? SEGMENT : SEGMENT + NAME
      isOpen &&= segment === '*'
    }
    isExact &&= segment !== '**' && segment !== '*'
  }

  return isExact ? EXACT + score : score
}

/** Every rule that sets `key`, most specific first (the order `matchRouteRule` tries them in). */
export function rulesWithKey<R extends object, K extends keyof R>(
  rules: Record<string, R> | undefined,
  key: K,
): { glob: string; value: NonNullable<R[K]> }[] {
  return Object.keys(rules ?? {})
    .sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a))
    .flatMap((glob) => {
      const value = rules?.[glob]?.[key]

      return value === undefined || value === null ? [] : [{ glob, value: value as NonNullable<R[K]> }]
    })
}

/** Escape a string for literal use inside a `RegExp` source. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
