/**
 * The glob language of `zero({ routeRules })` keys: `*` is one path segment,
 * `**` any depth. Separate from `route-modes.ts` so the request pipeline does
 * not load the build-table code with it.
 */
import { matchWildcards } from './wildcards'

/** One segment (`*`) / any-depth (`**`) glob match against a path. Pure. */
export function matchesRouteGlob(glob: string, path: string): boolean {
  // A route-pattern param segment (`:slug`) in `path` is a concrete segment
  // here: only wildcards match it.
  return matchWildcards(globSegments(glob), globSegments(path), '**', (wanted, segment) => wanted === '*' || wanted === segment)
}

/** Does the glob name every page, at any depth? `/**` does, with or without a `*` beside it; `/*` names one level. */
export function namesEveryPage(glob: string): boolean {
  const segments = globSegments(glob)

  return segments.includes('**') && segments.every((segment) => segment === '*' || segment === '**')
}

/** The segments of a glob or a path: empty ones say nothing. */
export const globSegments = (path: string): string[] => path.split('/').filter(Boolean)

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

/** Specificity sort: exact > more segments > `*` over `**`. Pure. */
export function ruleSpecificity(glob: string): number {
  const segs = glob.split('/').filter(Boolean)
  let score = segs.length * 100
  for (const s of segs) {
    if (s === '**') score -= 50
    else if (s === '*') score -= 10
  }

  return score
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
