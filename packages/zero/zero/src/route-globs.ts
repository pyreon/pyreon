/**
 * The glob language of `zero({ routeRules })` keys: `*` is one path segment,
 * `**` any depth. Separate from `route-modes.ts` so the request pipeline does
 * not load the build-table code with it.
 */
import { _canonicalPathname } from '@pyreon/server/internal'
import { matchWildcards } from './wildcards'

/** The segments of a glob or a path: empty ones say nothing. */
export const globSegments = (path: string): string[] => path.split('/').filter(Boolean)

/**
 * A name in a path as a person reads it. One that does not decode stays as it is, as the router leaves it. An encoded `/`
 * stays encoded: it is no segment boundary.
 */
export function readableName(name: string): string {
  if (!name.includes('%')) return name
  try {
    return decodeURIComponent(name.replace(/%2f/gi, '%252F'))
  } catch {
    return name
  }
}

/**
 * `pathname` as a person writes it: the canonical path, each name decoded. THE form in which the path of a request is
 * compared with what an app wrote (a key of `routeRules`, a pattern of a middleware); the pattern is read by it, too.
 */
export function readablePath(pathname: string): string {
  const path = _canonicalPathname(pathname)

  return path.includes('%') ? path.split('/').map(readableName).join('/') : path
}

/** {@link readablePath} for the rules of a page: `/a/index.html` is the file that `/a` is served from. */
export const pagePath = (pathname: string): string => readablePath(pathname).replace(/\/index\.html$/, '') || '/'

/** The segments of a key: names as a person reads them, `*` and `**`. */
export const keySegments = (glob: string): string[] => globSegments(pagePath(glob))

/** One segment (`*`) / any-depth (`**`) glob match against a path (from {@link readablePath}). Pure. */
export function matchesRouteGlob(glob: string, path: string): boolean {
  // A route-pattern param segment (`:slug`) in `path` is a concrete segment
  // here: only wildcards match it.
  return matchWildcards(keySegments(glob), globSegments(path), '**', (wanted, segment) => wanted === '*' || wanted === segment)
}

/**
 * What a key needs in place of `segment`, which is itself when it says the same to the server, to the build and to every
 * host. The name of a parameter, and a name with a wildcard in it, do not: some read it as text, some as a pattern.
 */
function keySegment(segment: string): string {
  if (segment === '*' || segment === '**') return segment
  // `[...path]`, `[[id]]`, `:path*` and `:id?` can be more than one segment, or none.
  if (/^\[(?:\.\.\.|\[).*\]$|^:.*[*+?]$/.test(segment)) return '**'

  return /\*|\[.+\]|:[a-z_]/i.test(segment) ? '*' : segment
}

/** What is wrong with the keys of `routeRules`: one sentence for each that has a parameter, with the key to write. */
export function ruleKeyProblems(rules: object | null | undefined): string[] {
  return Object.keys(rules ?? {}).flatMap((key) => {
    const segments = globSegments(key)
    const needed = segments.map(keySegment)
    if (needed.every((segment, i) => segment === segments[i])) return []

    return (
      `\`routeRules[${JSON.stringify(key)}]\` has the name of a parameter or a \`*\` inside a name. A key has names, \`*\` for any one ` +
      `segment and \`**\` for any number. Write ${JSON.stringify(`/${needed.join('/')}`)}.`
    )
  })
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
