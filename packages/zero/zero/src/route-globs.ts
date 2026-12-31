/**
 * The glob language of `zero({ routeRules })` keys: `*` is one path segment,
 * `**` any depth. Separate from `route-modes.ts` so the request pipeline does
 * not load the build-table code with it.
 */
import { _readPath } from '@pyreon/router/internal'
import { matchWildcards } from './wildcards'

/** The segments of a glob or a path: empty ones say nothing, and a `**` behind another one does not either. */
export function globSegments(path: string): string[] {
  const segments = path.split('/').filter(Boolean)

  return path.includes('**') ? segments.filter((segment, i) => segment !== '**' || segments[i - 1] !== '**') : segments
}

/** Does the glob name every page, at any depth? `/**` does, with or without a `*` beside it; `/*` names one level. */
export function namesEveryPage(glob: string): boolean {
  const segments = keySegments(glob)

  return segments.includes('**') && segments.every((segment) => segment === '*' || segment === '**')
}

/**
 * The path of a request as a person writes it: each name read, and no empty segment inside. THE form in which it is compared
 * with what an app wrote (a key of `routeRules`, a pattern of a middleware), which is `_readPath(pattern, true)`. The signs of
 * a pattern (`*`, `:id`) are looked for BEFORE that: `%2A` is a name.
 */
export const readablePath = (pathname: string): string => _readPath(pathname.replace(/\/{2,}/g, '/'))

/** `path` for `matchGlob`, in which `*` and `?` of a name are not the ones of a pattern. */
export const withoutWildcards = (path: string): string => path.replaceAll('*', '%2A').replaceAll('?', '%3F')

/** `/a/index.html` is the file that `/a` is served from, so the keys for `/a` are the ones for it. */
const withoutIndexFile = (path: string): string => path.replace(/\/index\.html$/, '')

/** `path` for the rules of a page. */
export const pagePath = (path: string): string => withoutIndexFile(readablePath(path)) || '/'

/** The segments of a key: names as a person reads them, `*` and `**`. */
export const keySegments = (glob: string): string[] => globSegments(_readPath(pagePath(glob), true))

/** Whether `path` is one of the paths that `wanted` (names, `*` and `**`) is for. */
function matchesSegments(wanted: readonly string[], path: string): boolean {
  // A route-pattern param segment (`:slug`) in `path` is a concrete segment
  // here: only wildcards match it.
  return matchWildcards(wanted, globSegments(path), '**', (one, segment) => one === '*' || one === segment)
}

/** One segment (`*`) / any-depth (`**`) glob match against a path (from {@link readablePath}). Pure. */
export const matchesRouteGlob = (glob: string, path: string): boolean => matchesSegments(keySegments(glob), path)

/**
 * {@link matchesRouteGlob} for a path a file is served at. `/a/index.html` is the page `/a`, so it is none of `/a/*`. A name
 * can have a `.html` of its own: a glob for `/a.html` and one for `/a` are both for that file. With {@link globSegments} as
 * `segmentsOf` the names of the glob are written as those of `path`, whatever form that is.
 */
export function matchesServedPath(glob: string, path: string, segmentsOf: (glob: string) => string[] = keySegments): boolean {
  const page = withoutIndexFile(path)
  const wanted = segmentsOf(glob)

  return matchesSegments(wanted, page) || (page.endsWith('.html') && matchesSegments(wanted, page.slice(0, -'.html'.length)))
}

/** What each segment that is a name or `*` counts, and what a name counts more. Both are more than a path has segments. */
const SEGMENT = 1e6
const NAME = 1e3
/** A key without a wildcard is above every pattern, however long the pattern is. */
const EXACT = 1e12

/**
 * Where a key stands among the ones that match the same path, higher first. Pure.
 *
 * One without wildcards names its page, so it is before every pattern. Of two patterns the one with more segments that are
 * a name or `*` is first, then the one with more names. `**` can stand for nothing, so it only counts against its pattern,
 * once between two names.
 *
 * So a pattern whose paths are all paths of another is above it, and two for the same paths are equal. The files of the
 * hosts need that as well: there the narrower rule comes last.
 */
export const ruleSpecificity = (glob: string): number => specificityOf(keySegments(glob))

/** {@link ruleSpecificity} of names, `*` and `**`. */
export function specificityOf(segments: readonly string[]): number {
  let score = 0
  let isExact = true
  let isOpen = false
  for (const segment of segments) {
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
