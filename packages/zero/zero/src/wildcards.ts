// ─── wildcards.ts ──────────────────────────────────────────────────────────
//
// Internal: the one wildcard matcher behind the patterns zero accepts, the
// `rules` of `cacheMiddleware` (`matchGlob`) and `routeRules`
// (`matchesRouteGlob` in `route-modes.ts`). Which page serves a path is the
// router's answer (`page-paths.ts`). A pattern is compared directly, never
// turned into a regular expression: the time one path takes must not depend on
// how many wildcards the pattern has.

/**
 * Match `input` against `pattern`, item by item: `many` stands for any number
 * of items (zero included), every other pattern item for exactly one, the one
 * `accepts` says it takes. Works on the characters of a string and on a list
 * of path segments alike.
 *
 * Only the LAST `many` is ever reconsidered: an earlier one took the shortest
 * run that let the pattern go on, and a longer run could only leave less input
 * for the rest. So the work is at most `pattern.length * input.length` steps,
 * linear in the path for a given pattern, whatever the pattern looks like.
 *
 * @internal
 */
export function matchWildcards(
  pattern: ArrayLike<string>,
  input: ArrayLike<string>,
  many: string,
  accepts: (wanted: string, item: string) => boolean,
): boolean {
  let p = 0
  let i = 0
  let resumePattern = -1
  let resumeInput = 0
  while (i < input.length) {
    const wanted = p < pattern.length ? pattern[p] : undefined
    if (wanted === many) {
      resumePattern = ++p
      resumeInput = i
    } else if (wanted !== undefined && accepts(wanted, input[i] as string)) {
      p++
      i++
    } else if (resumePattern !== -1) {
      p = resumePattern
      i = ++resumeInput
    } else {
      return false
    }
  }
  while (p < pattern.length && pattern[p] === many) p++

  return p === pattern.length
}

/**
 * Glob over a whole path: `*` matches anything including `/`, `?` one
 * character.
 *
 * @internal Exported for testing
 */
export function matchGlob(pattern: string, path: string): boolean {
  return matchWildcards(pattern, path, '*', (wanted, char) => wanted === '?' || wanted === char)
}
